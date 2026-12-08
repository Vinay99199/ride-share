import mongoose from "mongoose";

export const assertTransactionCompatibleTopology = (topology) => {
  if (!topology?.setName && topology?.msg !== "isdbgrid") {
    throw new Error(
      "Production MongoDB must be a replica set or sharded cluster to support transactions"
    );
  }
};

const connectDB = async () => {
  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });
  if (process.env.NODE_ENV === "production") {
    let topology;
    try {
      topology = await mongoose.connection.db.admin().command({ hello: 1 });
    } catch (error) {
      await mongoose.disconnect();
      throw error;
    }
    try {
      assertTransactionCompatibleTopology(topology);
    } catch (error) {
      await mongoose.disconnect();
      throw error;
    }
  }
  console.log("MongoDB connected successfully");
};

export default connectDB;