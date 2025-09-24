require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// MongoDB 연결
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('MongoDB 연결 성공'))
  .catch(err => console.error('MongoDB 연결 실패:', err));

// Inventory 모델 (센서 데이터 포함)
const inventorySchema = new mongoose.Schema({
  location: { type: String, required: true },
  quantity: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['empty', 'low', 'normal', 'enough'], default: 'normal' },
  sensor_data: {
    distance_cm: Number,
    weight_g: Number,
    distance_quantity: Number,
    weight_quantity: Number,
    calculation_method: String
  },
  last_updated: { type: Date, default: Date.now }
});

inventorySchema.index({ location: 1 }, { unique: true });

const Inventory = mongoose.model('Inventory', inventorySchema);

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: "Meit IoT 재고 관리 서버 (MongoDB)",
    version: "1.0.0"
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: "서버 정상 작동중",
    uptime: Math.floor(process.uptime())
  });
});

app.post('/api/inventory/update', async (req, res) => {
  try {
    const { location, distance_cm, full_height_cm, pad_thickness_cm, weight_g, pad_weight_g } = req.body;
    
    // 고정값들
    const FULL_HEIGHT = 20.0;
    const PAD_THICKNESS = 0.5;
    const PAD_WEIGHT = 12.5;  //패드 하나 무게
    
    // 실제 사용할 값들 (입력값이 있으면 사용, 없으면 고정값)
    const actualFullHeight = full_height_cm || FULL_HEIGHT;
    const actualPadThickness = pad_thickness_cm || PAD_THICKNESS;
    const actualPadWeight = pad_weight_g || PAD_WEIGHT;
    
    // 수량 계산
    const distance_quantity = Math.max(0, Math.floor((actualFullHeight - distance_cm) / actualPadThickness));
    const weight_quantity = Math.max(0, Math.floor(weight_g / actualPadWeight));
    const final_quantity = Math.min(distance_quantity, weight_quantity);
    
    // 계산 방법 결정
    let calculation_method = 'conservative';
    if (distance_quantity === weight_quantity) {
      calculation_method = 'exact_match';
    } else if (Math.abs(distance_quantity - weight_quantity) <= 2) {
      calculation_method = 'close_values';
    }
    
    // 상태 결정
    let status = 'normal';
    if (final_quantity === 0) status = 'empty';
    else if (final_quantity <= 3) status = 'low';

    const inventoryData = {
      location,
      quantity: final_quantity,
      status,
      sensor_data: {
        distance_cm,
        weight_g,
        distance_quantity,
        weight_quantity,
        calculation_method
      },
      last_updated: new Date()
    };

    const inventory = await Inventory.findOneAndUpdate(
      { location },
      inventoryData,
      { upsert: true, new: true }
    );

    console.log(`재고 업데이트: ${location} = ${final_quantity}개 (${status}) [거리:${distance_quantity}, 무게:${weight_quantity}]`);
    
    res.json({
      success: true,
      message: "재고 업데이트 완료",
      data: {
        location: inventory.location,
        quantity: inventory.quantity,
        status: inventory.status,
        last_updated: inventory.last_updated.toLocaleString('ko-KR')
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

app.get('/api/inventory', async (req, res) => {
  try {
    const inventories = await Inventory.find({}, 'location quantity status last_updated')
      .sort({ last_updated: -1 });
    
    const cleanData = inventories.map(item => ({
      location: item.location,
      quantity: item.quantity,
      status: item.status,
      last_updated: item.last_updated.toLocaleString('ko-KR')
    }));

    const stats = {
      total_locations: inventories.length,
      empty: inventories.filter(item => item.status === 'empty').length,
      low: inventories.filter(item => item.status === 'low').length,
      normal: inventories.filter(item => item.status === 'normal').length
    };

    res.json({
      success: true,
      data: cleanData,
      statistics: stats
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "조회 오류"
    });
  }
});

app.get('/api/inventory/:location', async (req, res) => {
  try {
    const { location } = req.params;
    const inventory = await Inventory.findOne({ location }, 'location quantity status last_updated');
    
    if (!inventory) {
      return res.status(404).json({ 
        success: false, 
        message: "해당 위치의 재고를 찾을 수 없습니다" 
      });
    }
    
    res.json({ 
      success: true, 
      data: {
        location: inventory.location,
        quantity: inventory.quantity,
        status: inventory.status,
        last_updated: inventory.last_updated.toLocaleString('ko-KR')
      }
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      message: "조회 오류" 
    });
  }
});

// 센서 데이터 포함된 상세 조회 (디버깅/분석용)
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

// 프론트엔드 형식에 맞춘 대시보드용 API
app.get('/api/dashboard', async (req, res) => {
  try {
    const inventories = await Inventory.find({}, 'location quantity status last_updated')
      .sort({ location: 1 });
    
    // 위치명 매핑 함수
    const getKoreanLocationName = (location) => {
      const locationMaps = {
        'Myungshin_1F': { building: '명신관', floor: '1층' },
        'Myungshin_2F': { building: '명신관', floor: '2층' },
        'Library_1F': { building: '도서관', floor: '1층' },
        'Library_2F': { building: '도서관', floor: '2층' },
        'Prime_1F': { building: '프라임관', floor: '1층' },
        'Prime_3F': { building: '프라임관', floor: '3층' },
        'Sunheon_1F': { building: '순헌관', floor: '1층'},
        'Student_2F': { building: '학생회관', floor: '2층' },
        'Jinri_1F': { building: '진리관', floor: '1층'},
        'Renaissance_1F': {building: '르네상스홀', floor: '1층'}
      };
      
      return locationMaps[location] || { 
        building: location.split('_')[0] || '기타', 
        floor: location.split('_')[1] || '1층' 
      };
    };
    
    // 프론트엔드가 원하는 형식으로 변환
    const transformedData = inventories.map(item => {
      const locationInfo = getKoreanLocationName(item.location);
      
      return {
        building: locationInfo.building,
        floor: locationInfo.floor,
        location: item.location,
        currentStock: item.quantity,
        maxStock: 50, // 기본 최대 용량
        status: item.status,
        lastUpdated: item.last_updated.toLocaleString('ko-KR'),
        dailyUsage: Math.floor(Math.random() * 15) + 5 // 5-20 사이 랜덤값
      };
    });
    
    res.json({
      success: true,
      data: transformedData
    });
  } catch (error) {
    console.error('대시보드 조회 오류:', error);
    res.status(500).json({
      success: false,
      message: "대시보드 조회 오류"
    });
  }
});

app.listen(PORT, () => {
  console.log(`Meit 서버 실행: http://localhost:${PORT}`);
  console.log(`재고 API: http://localhost:${PORT}/api/inventory`);
  console.log(`대시보드: http://localhost:${PORT}/api/dashboard`);
});