require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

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

// Inventory 모델 - quantity와 stock 둘 다 지원
const inventorySchema = new mongoose.Schema({
  location: { type: String, required: true },
  stock: { type: Number, min: 0 },        // 새로운 필드
  quantity: { type: Number, min: 0 },     // 기존 필드 (임시 지원)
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

// 실제 재고량 가져오기 (stock 우선, 없으면 quantity)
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

// Flask 서버로부터 데이터 받는 API
app.post('/api/inventory/update', async (req, res) => {
  try {
    const { location, stock } = req.body;
    
    console.log('받은 데이터:', { location, stock });
    
    // 입력 검증
    if (!location || stock === undefined) {
      return res.status(400).json({
        success: false,
        message: "location과 stock이 필요합니다"
      });
    }

    const stockValue = parseInt(stock);
    const status = getStatus(stockValue);
    
    // 기존 데이터 있는지 확인하고 업데이트
    const existingItem = await Inventory.findOne({ location });
    
    const inventoryData = {
      location,
      stock: stockValue,
      status,
      last_updated: new Date()
    };
    
    // quantity 필드가 있다면 제거하고 stock으로 통일
    if (existingItem && existingItem.quantity !== undefined) {
      await Inventory.findOneAndUpdate(
        { location },
        { 
          $set: inventoryData,
          $unset: { quantity: "" }  // quantity 필드 제거
        },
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
    res.status(500).json({
      success: false,
      message: "서버 오류",
      error: error.message
    });
  }
});

// 전체 재고 조회 API - location, stock, status, last_updated만 반환
app.get('/api/inventory', async (req, res) => {
  try {
    const inventories = await Inventory.find({})
      .sort({ last_updated: -1 });
    
    console.log('DB에서 가져온 데이터:', inventories.map(item => ({
      location: item.location,
      stock: item.stock,
      quantity: item.quantity,
      status: item.status
    })));
    
    const cleanData = inventories.map(item => {
      const actualStock = getActualStock(item);
      return {
        location: item.location,
        stock: actualStock,
        status: item.status,
        last_updated: item.last_updated
      };
    });

    console.log('클라이언트로 보내는 데이터:', cleanData);
    res.json(cleanData);
  } catch (error) {
    console.error('재고 조회 오류:', error);
    res.status(500).json({
      success: false,
      message: "조회 오류"
    });
  }
});

// 대시보드용 API - location, stock, status만 반환
app.get('/api/dashboard', async (req, res) => {
  try {
    const inventories = await Inventory.find({})
      .sort({ location: 1 });
    
    const cleanData = inventories.map(item => {
      const actualStock = getActualStock(item);
      return {
        location: item.location,
        stock: actualStock,
        status: item.status
      };
    });
    
    console.log('대시보드 데이터:', cleanData);
    res.json({
      success: true,
      data: cleanData
    });
  } catch (error) {
    console.error('대시보드 조회 오류:', error);
    res.status(500).json({
      success: false,
      message: "대시보드 조회 오류"
    });
  }
});

// 특정 위치 재고 조회
app.get('/api/inventory/:location', async (req, res) => {
  try {
    const { location } = req.params;
    const inventory = await Inventory.findOne({ location });
    
    if (!inventory) {
      return res.status(404).json({ 
        success: false, 
        message: "해당 위치의 재고를 찾을 수 없습니다" 
      });
    }
    
    const actualStock = getActualStock(inventory);
    
    res.json({ 
      success: true, 
      data: {
        location: inventory.location,
        stock: actualStock,
        status: inventory.status,
        last_updated: inventory.last_updated
      }
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: "조회 오류" 
    });
  }
});

// 상세 정보 조회 (디버깅용)
app.get('/api/inventory/:location/details', async (req, res) => {
  try {
    const { location } = req.params;
    const inventory = await Inventory.findOne({ location });
    
    if (!inventory) {
      return res.status(404).json({ 
        success: false, 
        message: "해당 위치의 재고를 찾을 수 없습니다" 
      });
    }
    
    res.json({ 
      success: true, 
      data: inventory
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: "조회 오류" 
    });
  }
});

// DB 마이그레이션 API (quantity -> stock 변환)
app.post('/api/admin/migrate', async (req, res) => {
  try {
    const result = await Inventory.updateMany(
      { quantity: { $exists: true }, stock: { $exists: false } },
      [
        { $addFields: { stock: "$quantity" } },
        { $unset: "quantity" }
      ]
    );
    
    res.json({
      success: true,
      message: "마이그레이션 완료",
      modifiedCount: result.modifiedCount
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "마이그레이션 실패",
      error: error.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`=== Meit IoT 재고 관리 서버 실행 ===`);
  console.log(`포트: ${PORT}`);
  console.log(`재고 API: http://localhost:${PORT}/api/inventory`);
  console.log(`재고 업데이트: http://localhost:${PORT}/api/inventory/update`);
  console.log(`대시보드: http://localhost:${PORT}/api/dashboard`);
  console.log(`마이그레이션: POST http://localhost:${PORT}/api/admin/migrate`);
  console.log(`=====================================`);
});