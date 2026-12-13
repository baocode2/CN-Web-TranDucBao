// Chạy backend trên MongoDB in-memory với dữ liệu kiểm thử: node test/test-server.js [port]
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-only-for-local-testing-0123456789";
process.env.CORS_ORIGINS =
  process.env.CORS_ORIGINS || "http://127.0.0.1:5500,http://localhost:5500,http://127.0.0.1:8080,http://localhost:8080";

const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../server");
const seed = require("../seed");
const testData = require("./test-data");

(async () => {
  const mongo = await MongoMemoryServer.create({ instance: { dbName: "it4409_rbac" } });
  await mongoose.connect(mongo.getUri());
  await seed(testData);
  const port = Number(process.argv[2] || 3001);
  app.listen(port, () => console.log(`TEST server on http://localhost:${port} (in-memory MongoDB, seeded)`));
})();
