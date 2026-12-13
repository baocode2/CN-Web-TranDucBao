# Ex3 — Fullstack RBAC (bản nháp tham khảo do AI viết)

Báo cáo đầy đủ: [bao-cao.html](bao-cao.html) (mục 13 ghi rõ phần việc do AI thực hiện).

```bash
cd backend
npm install
cp .env.example .env      # điền MONGODB_URI, JWT_SECRET
npm run seed              # tạo dữ liệu mẫu (sửa seed-data.js: MSSV, họ tên thật)
npm start                 # http://localhost:3001/api/v1
```

Frontend: mở `frontend/index.html` bằng VS Code Live Server (http://127.0.0.1:5500).

Kiểm thử (MongoDB in-memory, không cần DB thật):

```bash
npm test                  # 55 kiểm thử API, gồm T01–T24
npm run test:server       # backend test ở :3001 với dữ liệu test
npm run test:ui           # 65 kiểm tra giao diện trong jsdom (cần test:server đang chạy)
```
