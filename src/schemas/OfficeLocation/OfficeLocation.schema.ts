import mongoose, { Document, Schema } from "mongoose";

export interface OfficeLocationI extends Document {
  company: mongoose.Types.ObjectId;
  name: string;
  code: string;
  address?: string;
  city: string;
  state?: string;
  country?: string;
  pinCode?: string;
  latitude?: number | null;
  longitude?: number | null;
  is_active: boolean;
  assetImportFence?: number;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const OfficeLocationSchema = new Schema<OfficeLocationI>(
  {
    company: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    address: { type: String, trim: true },
    city: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    state: { type: String, trim: true },
    country: { type: String, trim: true },
    pinCode: { type: String, trim: true },
    latitude: { type: Number, min: -90, max: 90, default: null },
    longitude: { type: Number, min: -180, max: 180, default: null },
    // Imports touch this field transactionally so a concurrent archive/rename cannot escape revalidation.
    assetImportFence: { type: Number, select: false },
    is_active: {
      type: Boolean,
      default: true,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  { timestamps: true, optimisticConcurrency: true }
);

OfficeLocationSchema.index(
  { company: 1, code: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: null },
  }
);

OfficeLocationSchema.index({ company: 1, name: 1 }, {
  name: "active_office_location_name_unique", unique: true,
  partialFilterExpression: { deletedAt: null }, collation: { locale: "en", strength: 2 },
});

const OfficeLocation =
  (mongoose.models.OfficeLocation as mongoose.Model<OfficeLocationI>) ||
  mongoose.model<OfficeLocationI>("OfficeLocation", OfficeLocationSchema);

export default OfficeLocation;
