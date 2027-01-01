import mongoose from "mongoose";

let cached = (global as any).mongoose || { conn: null, promise: null, listenersBound: false };

const connectToDatabase = async () => {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // Clear stale cached handle if the serverless socket closed while idle.
  if (mongoose.connection.readyState !== 1 && mongoose.connection.readyState !== 2) {
    cached.conn = null;
  }

  const uri = process.env.MONGODB_URI as string;

  if (!uri) {
    throw new Error("MONGODB_URI not defined");
  }

  if (!cached.listenersBound) {
    cached.listenersBound = true;
    mongoose.connection.on("disconnected", () => {
      cached.conn = null;
    });
    mongoose.connection.on("error", () => {
      cached.conn = null;
      cached.promise = null;
    });
  }

  try {
    if (!cached.promise) {
      console.log("Connecting to MongoDB...");
      const isServerlessOrProd =
        Boolean(process.env.VERCEL) ||
        String(process.env.NODE_ENV || "").trim().toLowerCase() === "production";

      cached.promise = mongoose.connect(uri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        socketTimeoutMS: 20000,
        maxIdleTimeMS: 60000,
        heartbeatFrequencyMS: 10000,
        maxPoolSize: isServerlessOrProd ? 5 : 10,
        minPoolSize: 1,
        autoIndex: !isServerlessOrProd,
        bufferCommands: false,
      });
    }

    const conn = await cached.promise;
    cached.conn = conn;
    (global as any).mongoose = cached;

    console.log("MongoDB connected");
    return conn;
  } catch (error: any) {
    cached.conn = null;
    cached.promise = null;
    console.error("MongoDB error:", error.message);
    throw error;
  }
};

export default connectToDatabase;
