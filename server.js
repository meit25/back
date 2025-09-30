require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({
  origin: ['http://localhost:3001', 'http://localhost:3000'],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

// MongoDB 연결
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('MongoDB 연결 성공'))
  .catch(err => console.error('MongoDB 연결 실패:', err));

// Inventory 모델
const inventorySchema = new mongoose.Schema({
  location: { type: String, required: true },
  stock: { type: Number, min: 0 },
  quantity: { type: Number, min: 0 }, // 임시 지원
  status: { type: String, enum: ['empty', 'low', 'normal'], default: 'normal' },
  last_updated: { type: Date, default: Date.now }
});

inventorySchema.index({ location: 1 }, { unique: true });
const Inventory = mongoose.model('Inventory', inventorySchema);

// 상태 계산 함수
function getStatus(stockValue) {
  if (stockValue === 0) return 'empty';
  if (stockValue <= 3) return 'low';
  return 'normal';
}

// 실제 재고량 가져오기
function getActualStock(item) {
  return item.stock !== undefined ? item.stock : (item.quantity || 0);
}

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: "Meit IoT 재고 관리 서버 (MongoDB)",
    version: "2.0.0"
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: "서버 정상 작동중",
    uptime: Math.floor(process.uptime())
  });
});

// ✅ FastAPI 프록시 예측 API
app.post('/api/predict', async (req, res) => {
  try {
    const { history, periods } = req.body;
    const response = await axios.post('http://localhost:8000/predict', {
      history,
      periods
    });
    res.json(response.data);
  } catch (error) {
    console.error('AI 서버 호출 오류:', error.message);
    res.status(500).json({ success: false, message: 'AI 서버 연결 실패' });
  }
});

// 재고 업데이트 API
app.post('/api/inventory/update', async (req, res) => {
  try {
    const { location, stock } = req.body;
    console.log('받은 데이터:', { location, stock });

    if (!location || stock === undefined) {
      return res.status(400).json({
        success: false,
        message: "location과 stock이 필요합니다"
      });
    }

    const stockValue = parseInt(stock);
    const status = getStatus(stockValue);
    const existingItem = await Inventory.findOne({ location });

    const inventoryData = {
      location,
      stock: stockValue,
      status,
      last_updated: new Date()
    };

    if (existingItem && existingItem.quantity !== undefined) {
      await Inventory.findOneAndUpdate(
        { location },
        { $set: inventoryData, $unset: { quantity: "" } },
        { upsert: true, new: true }
      );
    } else {
      await Inventory.findOneAndUpdate(
        { location },
        inventoryData,
        { upsert: true, new: true }
      );
    }

    console.log(`재고 업데이트: ${location} = ${stockValue}개 (${status})`);

    res.json({
      success: true,
      message: "재고 업데이트 완료",
      data: {
        location,
        stock: stockValue,
        status,
        last_updated: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('재고 업데이트 오류:', error);
    res.status(500).json({ success: false, message: "서버 오류", error: error.message });
  }
});

// 전체 재고 조회
app.get('/api/inventory', async (req, res) => {
  try {
    const inventories = await Inventory.find({}).sort({ last_updated: -1 });
    const cleanData = inventories.map(item => ({
      location: item.location,
      stock: getActualStock(item),
      status: item.status,
      last_updated: item.last_updated
    }));
    res.json(cleanData);
  } catch (error) {
    console.error('재고 조회 오류:', error);
    res.status(500).json({ success: false, message: "조회 오류" });
  }
});

// 대시보드용 API
app.get('/api/dashboard', async (req, res) => {
  try {
    const inventories = await Inventory.find({}).sort({ location: 1 });
    const cleanData = inventories.map(item => ({
      location: item.location,
      stock: getActualStock(item),
      status: item.status
    }));
    res.json({ success: true, data: cleanData });
  } catch (error) {
    console.error('대시보드 조회 오류:', error);
    res.status(500).json({ success: false, message: "대시보드 조회 오류" });
  }
});

// 특정 위치 재고 조회
app.get('/api/inventory/:location', async (req, res) => {
  try {
    const { location } = req.params;
    const inventory = await Inventory.findOne({ location });
    if (!inventory) {
      return res.status(404).json({ success: false, message: "해당 위치의 재고를 찾을 수 없습니다" });
    }
    res.json({
      success: true,
      data: {
        location: inventory.location,
        stock: getActualStock(inventory),
        status: inventory.status,
        last_updated: inventory.last_updated
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "조회 오류" });
  }
});

// 상세 정보 조회
app.get('/api/inventory/:location/details', async (req, res) => {
  try {
    const { location } = req.params;
    const inventory = await Inventory.findOne({ location });
    if (!inventory) {
      return res.status(404).json({ success: false, message: "해당 위치의 재고를 찾을 수 없습니다" });
    }
    res.json({ success: true, data: inventory });
  } catch (error) {
    res.status(500).json({ success: false, message: "조회 오류" });
  }
});

// DB 마이그레이션 API
app.post('/api/admin/migrate', async (req, res) => {
  try {
    const result = await Inventory.updateMany(
      { quantity: { $exists: true }, stock: { $exists: false } },
      [
        { $addFields: { stock: "$quantity" } },
        { $unset: "quantity" }
      ]
    );
    res.json({ success: true, message: "마이그레이션 완료", modifiedCount: result.modifiedCount });
  } catch (error) {
    res.status(500).json({ success: false, message: "마이그레이션 실패", error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`=== Meit IoT 재고 관리 서버 실행 ===`);
  console.log(`포트: ${PORT}`);
  console.log(`재고 API: http://localhost:${PORT}/api/inventory`);
  console.log(`예측 API: POST http://localhost:${PORT}/api/predict`);
  console.log(`대시보드: http://localhost:${PORT}/api/dashboard`);
  console.log(`=====================================`);
});
