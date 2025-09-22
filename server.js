require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

let inventoryData = [];

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: "Meit IoT 재고 관리 서버",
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

app.post('/api/inventory/update', (req, res) => {
  const { location, item, distance_cm, full_height_cm, pad_thickness_cm, weight_g, pad_weight_g } = req.body;
  
  const distance_quantity = Math.max(0, Math.floor((full_height_cm - distance_cm) / pad_thickness_cm));
  const weight_quantity = Math.max(0, Math.floor(weight_g / pad_weight_g));
  const final_quantity = Math.min(distance_quantity, weight_quantity);
  
  let status = 'normal';
  if (final_quantity === 0) status = 'empty';
  else if (final_quantity <= 3) status = 'low';

  const inventoryItem = {
    location,
    item,
    quantity: final_quantity,
    status,
    sensor_data: req.body,
    last_updated: new Date().toISOString()
  };

  const existingIndex = inventoryData.findIndex(data => data.location === location && data.item === item);
  
  if (existingIndex !== -1) {
    inventoryData[existingIndex] = inventoryItem;
  } else {
    inventoryData.push(inventoryItem);
  }

  console.log(`재고 업데이트: ${location}/${item} = ${final_quantity}개 (${status})`);
  
  res.json({
    success: true,
    message: "재고 업데이트 완료",
    data: inventoryItem
  });
});

app.get('/api/inventory', (req, res) => {
  const stats = {
    total_items: inventoryData.length,
    empty: inventoryData.filter(item => item.status === 'empty').length,
    low: inventoryData.filter(item => item.status === 'low').length,
    normal: inventoryData.filter(item => item.status === 'normal').length
  };

  res.json({
    success: true,
    data: inventoryData,
    statistics: stats
  });
});

app.get('/api/inventory/:location/:item', (req, res) => {
  const { location, item } = req.params;
  const inventoryItem = inventoryData.find(data => data.location === location && data.item === item);
  
  if (!inventoryItem) {
    return res.status(404).json({ success: false, message: "재고를 찾을 수 없습니다" });
  }
  
  res.json({ success: true, data: inventoryItem });
});

app.listen(PORT, () => {
  console.log(`Meit 서버 실행: http://localhost:${PORT}`);
  console.log(`재고 API: http://localhost:${PORT}/api/inventory`);
});