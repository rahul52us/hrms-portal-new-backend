import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import User from "../../schemas/User/User";
import { generateError } from "../config/function";
import dotenv, { populate } from "dotenv";
import {
  UserValidation,
  forgotEmailValidation,
  resetPasswordValidation,
} from "./utils/validation";
import generateToken, {
  generateResetPasswordToken,
} from "../config/generateToken";
import Company from "../../schemas/company/Company";
import Token from "../../schemas/Token/Token";
import ProfileDetails from "../../schemas/User/ProfileDetails";
import SendMail from "../config/sendMail/sendMail";
import {
  FORGOT_PASSWORD_EMAIL_TOKEN_TYPE,
  REGISTER_NEW_USER_TOKEN_TYPE,
} from "../config/sendMail/utils";
import { baseURL } from "../../config/helper/urls";
import {
  convertIdsToObjects,
  hashBcrypt,
} from "../../config/helper/function";
import { statusCode } from "../../config/helper/statusCode";
import { createToken } from "../../services/token/token.service";
import {
  ensurePermission,
  PERMISSION_KEYS,
} from "../../services/permissions/permission.utils";
import { resolveProjectWorkspaceAccess } from "../../services/project/projectAccess.service";
import { resolveTimesheetWorkspaceAccess } from "../../services/timesheet/timesheetOperationsAccess.service";
import { getAuthenticatedCompany } from "../config/requestCompanyContext";

dotenv.config();

async function getReportingDescendantIds(
  companyId: string,
  managerId: mongoose.Types.ObjectId
) {
  const users = await User.find({
    company: new mongoose.Types.ObjectId(companyId),
    deletedAt: { $exists: false },
  })
    .select("_id reportingManager")
    .lean();
  const directReportsByManager = new Map<string, mongoose.Types.ObjectId[]>();
  users.forEach((user: any) => {
    const reportingManagerId = String(user?.reportingManager || "");
    if (!reportingManagerId) return;
    directReportsByManager.set(reportingManagerId, [
      ...(directReportsByManager.get(reportingManagerId) || []),
      user._id,
    ]);
  });

  const descendants: mongoose.Types.ObjectId[] = [];
  const queue = [...(directReportsByManager.get(String(managerId)) || [])];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const userId = queue.shift()!;
    const normalizedId = String(userId);
    if (visited.has(normalizedId)) continue;
    visited.add(normalizedId);
    descendants.push(userId);
    queue.push(...(directReportsByManager.get(normalizedId) || []));
  }
  return descendants;
}

const MeUser = async (req: any, res: Response): Promise<any> => {
  const companyId = req.bodyData?.company ? String(req.bodyData.company) : "";
  const preloadedCompany = companyId ? getAuthenticatedCompany(req, companyId) : null;
  const isSuperadmin = String(req.bodyData?.role || "").toLowerCase() === "superadmin";

  const [profile_details, companyDetails, linkedCompanyDocuments, reportingManager, projectAccess, timesheetAccess] = await Promise.all([
    req.bodyData?.profile_details
      ? ProfileDetails.findById(req.bodyData.profile_details).lean()
      : null,
    companyId
      ? (preloadedCompany || Company.findById(companyId).lean())
      : null,
    isSuperadmin
      ? []
      : Company.find({
          type: "user",
          userId: req.userId,
          deletedAt: { $exists: false },
        })
          .populate("companyOrg", "company_name companyCode primaryThemeColor sidebarColors is_active")
          .sort({ lastActiveAt: -1, createdAt: -1 })
          .lean(),
    req.bodyData?.reportingManager
      ? User.findById(req.bodyData.reportingManager)
          .select("_id name username role designation")
          .lean()
      : null,
    resolveProjectWorkspaceAccess(req.bodyData),
    resolveTimesheetWorkspaceAccess(req.bodyData),
  ]);

  const memberships = linkedCompanyDocuments.map((membership: any) => {
    const company = membership.companyOrg;
    return {
      _id: membership._id,
      userId: membership.userId,
      companyId: company?._id || membership.companyOrg,
      company,
      role: "user",
      status: "active",
      joinedThrough: "course_enrollment",
      courseIds: membership.courseIds || [],
      lastActiveAt: membership.lastActiveAt,
      createdAt: membership.createdAt,
    };
  });
  const legacyCompanyId = String(req.bodyData?.company || "");
  const activeMembership =
    memberships.find((membership: any) => String(membership.companyId || "") === legacyCompanyId) ||
    memberships[0] ||
    null;
  const activeCompany = activeMembership?.company || companyDetails || null;
  
  console.log("DEBUG AUTH ME: department=", req.bodyData?.department, "location=", req.bodyData?.officeLocation);

  const identity = {
    ...req.bodyData,
    profile_details,
    companyDetails,
    reportingManager: reportingManager || null,
    projectAccess,
    timesheetAccess,
  };

  return res.status(200).send({
    message: `get successfully data`,
    data: {
      ...identity,
      user: identity,
      memberships,
      activeMembership,
      activeCompany,
      effectiveRole: activeMembership?.role || identity.role,
    },
    statusCode: 200,
    success: true,
  });
};

const createUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<any> => {
  try {
    const result = UserValidation.validate(req.body);
    if (result.error) {
      throw generateError(result.error.details, 422);
    }
    const existUser = await User.findOne({
      username: new RegExp(req.body.username, "i"),
    });
    if (existUser) {
      throw generateError(`${existUser.username} user already exists`, 400);
    }

    if (req.body.role !== "superadmin") {
      const selectedCompany = await Company.findOne({
        _id: req.body.company?.trim(),
        is_active: true,
      });
      if (!selectedCompany) {
        throw generateError(`Company does not exist`, 400);
      }

      const hashedPassword = await hashBcrypt(req.body.password);
      const user = new User({
        username: req.body.username,
        name: req.body.name,
        mobileNumber: req.body.mobileNumber,
        password: hashedPassword,
        company: selectedCompany._id,
        role: req.body.role,
        refrenceBy:req.body.refrenceBy || undefined,
        is_enabled: true,
      });
      const savedUser = await user.save();
      if (!savedUser) {
        throw generateError(`Cannot create the user`, 400);
      }

      const profileDetail = new ProfileDetails({ user: savedUser._id });
      const createdProfileDetail = await profileDetail.save();

      savedUser.profile_details = createdProfileDetail._id;
      await savedUser.save();

      if (selectedCompany.verified_email_allowed) {
        const token = generateResetPasswordToken(savedUser._id);

        await createToken({
          userId: savedUser._id,
          token: token,
          type: REGISTER_NEW_USER_TOKEN_TYPE,
        });
        const sendMail: any = await SendMail(
          savedUser.name,
          savedUser.username,
          `${baseURL}/verify-account/${token}`,
          "Register New User",
          "Register_email_templates.html"
        );

        if (!sendMail.success) {
          await savedUser.deleteOne();
          await profileDetail.deleteOne();
          throw generateError(
            `Failed to send mail to ${req.body.username} please try again later`,
            400
          );
        }

        return res.status(200).send({
          data: `Check your email and verify your ${user.username} account`,
          statusCode: 200,
          success: true,
          message: `Check your email and verify your ${user.username} account`,
        });
      } else {
        const { password, ...userData } = savedUser.toObject();
        const responseUser = {
          ...userData,
          authorization_token: generateToken({ userId: savedUser._id }),
        };
        return res.status(200).send({
          data: responseUser,
          statusCode: 200,
          success: true,
          message: `${user.username} account has been created for the ${selectedCompany.company_name} company`,
        });
      }
    } else {
      const user = new User({
        username: req.body.username,
        name: req.body.name || "Superadmin",
        code: `SADM-${Date.now().toString(36).toUpperCase()}`,
        role: req.body.role,
        is_enabled: true,
      });
      const createdUser = await user.save();
      if (!createdUser) {
        throw generateError(`Cannot create the user`, 400);
      }

      const token = generateResetPasswordToken(createdUser._id);
      const storeToken = new Token({
        userId: createdUser._id,
        token: token,
        type: REGISTER_NEW_USER_TOKEN_TYPE,
      });

      const savedToken = await storeToken.save();
      const sendMail: any = await SendMail(
        createdUser.username,
        createdUser.username,
        `${baseURL}/verify-account/${token}`,
        "Verify Your Account",
        "Register_email_templates.html"
      );

      if (!sendMail.success) {
        await createdUser.deleteOne();
        await savedToken.deleteOne();
        throw generateError(
          `Failed to send mail to ${req.body.username} please try again later`,
          400
        );
      }

      return res.status(201).send({
        message: `${createdUser.username} account has been created. Please verify your account.`,
        data: `${createdUser.username} account has been created. Please verify your account.`,
        statusCode: 201,
        success: true,
      });
    }
  } catch (err) {
    next(err);
  }
};

const VerifyEmailToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<any> => {
  try {
    const token = await Token.findOne({
      token: req.params.token,
    });
    if (token && token?.type === REGISTER_NEW_USER_TOKEN_TYPE) {
      const updatedData = await User.findById(token.userId).select("-password");
      if (updatedData) {
        if (updatedData.role !== "superadmin") {
          await token.deleteOne();
        }
        res.status(200).send({
          message: `Account has been verified succesfully`,
          success: true,
          data: updatedData,
          statusCode: 200,
        });
      } else {
        throw generateError(`Invalid token or token has been expired`, 400);
      }
    } else {
      throw generateError(`Invalid token or token has been expired`, 400);
    }
  } catch (err) {
    next(err);
  }
};

const forgotPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = forgotEmailValidation.validate(req.body);
    if (result.error) {
      throw generateError(result.error.details, 422);
    }

    const user = await User.findOne({ username: req.body.username });
    if (!user) {
      throw generateError(`${req.body.username} email does not exist`, 400);
    }

    const resetData = new Token({
      userId: user.id,
      token: generateResetPasswordToken(user.id),
      type: FORGOT_PASSWORD_EMAIL_TOKEN_TYPE,
    });
    const savedData = await resetData.save();
    if (!savedData) {
      throw generateError(`Cannot send the mail. Please try again later`, 400);
    }

    const sendMail: any = await SendMail(
      user.name,
      user.username,
      `${process.env.RESET_PASSWORD_LINK}/${resetData.token}`,
      "Reset Your Password",
      "forgot_email_templates.html"
    );
    if (!sendMail.success) {
      await resetData.deleteOne();
      throw generateError(`Cannot send the mail. Please try again later`, 400);
    }

    res.status(200).send({
      message: `Link has been sent to ${req.body.username} email`,
      data: `Link has been sent to ${req.body.username} email`,
      statusCode: 200,
      success: true,
    });
  } catch (err: any) {
    next(err);
  }
};

const resetPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = resetPasswordValidation.validate(req.body);
    if (result.error) {
      throw generateError(result.error.details, 422);
    }

    const token: any = await Token.findOne({ token: req.body.token });
    if (!token || token?.type !== FORGOT_PASSWORD_EMAIL_TOKEN_TYPE) {
      throw generateError(`Invalid token or token has expired`, 400);
    }

    const hashedPassword = await hashBcrypt(req.body.password);
    const user = await User.findByIdAndUpdate(token.userId, {
      $set: { password: hashedPassword, failedLoginAttempts: 0 },
      $unset: { lastFailedLoginAt: 1, loginLockedUntil: 1 },
    });

    if (!user) {
      throw generateError(`Invalid token or token has expired`, 400);
    }

    await token.deleteOne();
    await SendMail(
      user.name,
      user.username,
      `${baseURL}`,
      "Password Changed Successfully!",
      "reset_email_templates.html"
    );

    res.status(200).send({
      message: `Password has been changed successfully`,
      data: `Password has been changed successfully`,
      statusCode: 200,
      success: true,
    });
  } catch (err: any) {
    next(err);
  }
};

// get company of the companys

const getUsersByCompany = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
      const {
        searchValue,
        type,
        companyId,
        role,
        purpose,
        excludeUserId,
      } = req.query;

    try {
      const matchConditions: any = {};
      const requesterRole = String(req.bodyData?.role || "").toLowerCase();
      const isReportingManagerSearch = String(purpose || "").toLowerCase() === "reporting-manager";

      if (searchValue) {
        matchConditions.$or = [
          { name: { $regex: searchValue, $options: "i" } },
          { username: { $regex: searchValue, $options: "i" } },
          { code: { $regex: searchValue, $options: "i" } },
          { department: { $regex: searchValue, $options: "i" } },
        ];
      }

      if (type) {
        matchConditions.role = String(type).toLowerCase();
      }

      if (role) {
        matchConditions.role = String(role).toLowerCase();
      }

      const effectiveCompanyId =
        requesterRole === "superadmin" && companyId
          ? String(companyId)
          : String(req.bodyData.company || "");

      if (effectiveCompanyId && mongoose.Types.ObjectId.isValid(effectiveCompanyId)) {
        matchConditions.company = new mongoose.Types.ObjectId(effectiveCompanyId);
      }

      matchConditions.deletedAt = { $exists: false };

      if (isReportingManagerSearch) {
        ensurePermission(
          req.bodyData,
          PERMISSION_KEYS.ASSIGN_MANAGERS,
          "You do not have permission to search reporting managers"
        );

        matchConditions.role = { $nin: ["admin", "superadmin"] };
        matchConditions.is_enabled = { $ne: false };

        if (excludeUserId && mongoose.Types.ObjectId.isValid(String(excludeUserId))) {
          const excludedUserObjectId = new mongoose.Types.ObjectId(String(excludeUserId));
          const descendantIds =
            effectiveCompanyId && mongoose.Types.ObjectId.isValid(effectiveCompanyId)
              ? await getReportingDescendantIds(effectiveCompanyId, excludedUserObjectId)
              : [];

          matchConditions._id = {
            $nin: [excludedUserObjectId, ...descendantIds],
          };
        }

        if (requesterRole === "hr") {
          const scope = req.bodyData?.hrScope || {};
          const departments = Array.isArray(scope.departments)
            ? scope.departments.map((item: any) => String(item || "").trim()).filter(Boolean)
            : [];
          const teams = Array.isArray(scope.teams)
            ? scope.teams.map((item: any) => String(item || "").trim()).filter(Boolean)
            : [];
          const officeLocations = Array.isArray(scope.officeLocations)
            ? scope.officeLocations
                .map((item: any) => String(item?._id || item || "").trim())
                .filter((item: string) => mongoose.Types.ObjectId.isValid(item))
            : [];

          if (departments.length === 0) {
            throw generateError("HR department scope is not configured", 403);
          }

          matchConditions.department = {
            $in: departments.map(
              (department: string) =>
                new RegExp(`^${department.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
            ),
          };

          if (teams.length > 0) {
            matchConditions.team = {
              $in: teams.map(
                (team: string) =>
                  new RegExp(`^${team.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")
              ),
            };
          }

          if (officeLocations.length > 0) {
            matchConditions.officeLocation = {
              $in: officeLocations.map(
                (locationId: string) => new mongoose.Types.ObjectId(locationId)
              ),
            };
          }
        } else if (requesterRole === "departmenthead") {
          const requesterDepartment = String(req.bodyData?.department || "").trim();
          if (!requesterDepartment) {
            throw generateError("Department head is missing department access", 403);
          }

          matchConditions.department = new RegExp(
            `^${requesterDepartment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            "i"
          );
        }
      }

      if (!isReportingManagerSearch && requesterRole === "admin" && !role) {
        matchConditions.role = { $nin: ["admin", "superadmin"] };
      } else if (
        !isReportingManagerSearch &&
        requesterRole === "admin" &&
        ["admin", "superadmin"].includes(String(role).toLowerCase())
      ) {
        matchConditions.role = { $nin: ["admin", "superadmin"] };
      }

      const users = await User.aggregate([
        { $match: matchConditions },
        {
          $lookup: {
            from: "companies",
            localField: "company",
            foreignField: "_id",
            as: "company",
          },
        },
        {
          $unwind: {
            path: "$company",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $lookup: {
            from: "users",
            localField: "createdBy",
            foreignField: "_id",
            as: "createdBy",
          },
        },
        {
          $unwind: {
            path: "$createdBy",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $addFields: {
            departmentObjectId: {
              $convert: {
                input: "$department",
                to: "objectId",
                onError: null,
                onNull: null,
              },
            },
          },
        },
        {
          $lookup: {
            from: "departments",
            localField: "departmentObjectId",
            foreignField: "_id",
            as: "departmentDoc",
          },
        },
        {
          $unwind: {
            path: "$departmentDoc",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $project: {
            _id: 1,
            name: 1,
            username: 1,
            code: 1,
            role: 1,
            department: {
              $cond: {
                if: { $ne: [{ $type: "$departmentDoc" }, "missing"] },
                then: { departmentName: "$departmentDoc.departmentName" },
                else: "$department"
              }
            },
            team: 1,
            designation: 1,
            employeeNumber: 1,
            mobileNumber: 1,
            gender: 1,
            dateOfBirth: 1,
            pic: 1,
            address: 1,
            city: 1,
            state: 1,
            country: 1,
            postalCode: 1,
            is_enabled: 1,
            isEnabled: { $ne: ["$is_enabled", false] },
            status: {
              $cond: [
                { $eq: ["$is_enabled", false] },
                "INACTIVE",
                {
                  $cond: [
                    { $gt: [{ $strLenCP: { $ifNull: ["$password", ""] } }, 0] },
                    "ACTIVE",
                    "PENDING",
                  ],
                },
              ],
            },
            canLogin: {
              $and: [
                { $ne: ["$is_enabled", false] },
                { $gt: [{ $strLenCP: { $ifNull: ["$password", ""] } }, 0] },
              ],
            },
            company: {
              _id: "$company._id",
              name: "$company.company_name",
              company_name: "$company.company_name",
            },
            createdBy: {
              _id: "$createdBy._id",
              name: "$createdBy.name",
              username: "$createdBy.username",
            },
          },
        },
      ]);

      console.log("getUsersByCompany returning first user address:", users[0]?.address, users[0]?.city);
      res.status(statusCode.success).send({
        message: "Fetch Users Successfully",
        data: users,
        status: "success",
      });
    } catch (err: any) {
      throw err;
    }
  } catch (err) {
    next(err);
  }
};

const updateUserProfile = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const userDataToUpdate = {
      name: req.body.firstName + " " + req.body.lastName,
      username: req.body.username,
      pic: req.body.pic,
      bio: req.body.bio,
    };

    const updatedUser = await User.findByIdAndUpdate(
      req.userId,
      userDataToUpdate,
      { new: true }
    )
      .populate("profile_details")
      .session(session);

    if (!updatedUser) {
      throw generateError("User does not exist", 400);
    }

    const profileDetailsId = updatedUser.profile_details;
    const profileDetailsDataToUpdate = {
      addressInfo: req.body.addressInfo,
      motherName: req.body.motherName,
      fatherName: req.body.fatherName,
      sibling: req.body.sibling,
      nickName: req.body.nickName,
      phoneNo: req.body.phoneNo,
      mobileNo: req.body.mobileNo,
      emergencyNo: req.body.emergencyNo,
    };

    const updatedProfileDetails = await ProfileDetails.findByIdAndUpdate(
      profileDetailsId,
      profileDetailsDataToUpdate,
      { new: true }
    ).session(session);

    if (!updatedProfileDetails) {
      throw generateError("Profile details not found", 400);
    }

    await session.commitTransaction();
    session.endSession();

    res.status(200).send({
      message: "User and profile details updated successfully",
      data: {
        ...updatedUser.toObject(),
        profile_details: updatedProfileDetails.toObject(),
      },
      statusCode: 200,
      status: "success",
    });
  } catch (error: any) {
    await session.abortTransaction();
    session.endSession();
    next(error);
  }
};

export {
  createUser,
  MeUser,
  forgotPassword,
  resetPassword,
  updateUserProfile,
  VerifyEmailToken,
  getUsersByCompany,
};
