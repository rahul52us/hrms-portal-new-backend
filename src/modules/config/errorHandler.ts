import { Request, Response, NextFunction } from "express";

const errorMiddleware = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!res.headersSent) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  if (err?.name === "VersionError") {
    return res.status(409).send({ message: "This record changed in another request. Reload before trying again.", statusCode: 409, status: "error" });
  }
  res.status(err.statusCode || 500).send({
    message: err.message || "Internal Server Error",
    data: err.data || "Internal Server Error",
    statusCode: err.statusCode || 500,
    status: err.status || 'error',
  });
};

export default errorMiddleware;
