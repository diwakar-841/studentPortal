import "dotenv/config";
import mongoose from "mongoose";

export const startDB = async () => {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    throw new Error("MONGO_URI is not defined in the .env file");
  }

  await mongoose.connect(uri, {
    dbName: "student_mangament_test"
  });

  if (!mongoose.connection.name.endsWith("_test")) {
    const name = mongoose.connection.name;
    await mongoose.disconnect();
    throw new Error(`Refusing to run tests on database "${name}". Its name must end with "_test".`);
  }

  await Promise.all(Object.values(mongoose.connection.models).map((model) => model.syncIndexes()));
};

export const stopDB = async () => {
  await mongoose.disconnect();
};

export const clearDB = async () => {
  const { collections } = mongoose.connection;

  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
};
