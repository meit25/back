# Meit IoT 재고 관리 시스템

IoT 센서를 활용한 실시간 생리대 재고 관리 시스템입니다. 아두이노/ESP32 센서에서 수집한 거리와 무게 데이터를 기반으로 재고량을 자동 계산하고 관리합니다.

## 주요 기능

- **실시간 재고 추적**:거리 센서와 무게 센서를 통한 정확한 재고 계산
- **이중 센서 검증**: 거리 기반 계산과 무게 기반 계산의 교차 검증
- **자동 상태 분류**: enough, normal, low, empty 상태 자동 분류
- **클라우드 저장**: MongoDB Atlas를 통한 안정적인 데이터 저장
- **REST API**: 센서 데이터 수신 및 관리자 조회 기능

## 기술 스택

- **Backend**: Node.js + Express
- **Database**: MongoDB Atlas
- **IoT**: Arduino/ESP32 호환
- **API**: REST API

## API 엔드포인트

| Method | Endpoint | 설명 |
|--------|----------|------|
| GET | `/` | 서버 상태 정보 |
| GET | `/api/health` | 헬스체크 |
| POST | `/api/inventory/update` | 센서 데이터 업데이트 |
| GET | `/api/inventory` | 전체 재고 조회 |
| GET | `/api/inventory/:location` | 특정 위치 재고 조회 |
| GET | `/api/inventory/:location/details` | 센서 데이터 포함 상세 조회 |
| GET | `/api/dashboard` | 대시보드용 간소화된 데이터 |

## 센서 데이터 형식

```json
{
  "location": "Myungshin_1F",
  "distance_cm": 3.5,
  "weight_g": 185.0
}
```

## 수량 계산 로직

1. **거리 기반 계산**: `(전체 높이 - 측정 거리) / 생리대 두께`
2. **무게 기반 계산**: `현재 무게 / 생리대 단위 무게`
3. **최종 수량**: 두 값 중 작은 값 선택 (보수적 접근)

## 설치 및 실행

### 1. 의존성 설치
```bash
npm install
```

### 2. 환경 변수 설정
`.env` 파일 생성:
```env
PORT=3000
NODE_ENV=development
MONGODB_URI=your_mongodb_atlas_connection_string
```

### 3. 서버 실행
```bash
# 개발 모드
npm run dev

# 운영 모드
npm start
```

## 프로젝트 구조

```
Meit/
├── server.js          # 메인 서버 파일
├── package.json       # 프로젝트 설정
├── .env              # 환경 변수
├── tests/
│   └── api-test.http # API 테스트 파일
└── README.md
```

## 사용 예시

### 센서 데이터 전송 (아두이노)
```javascript
// HTTP POST 요청
POST /api/inventory/update
Content-Type: application/json

{
  "location": "Building_1F_WC",
  "distance_cm": 5.2,
  "weight_g": 180.5
}
```

### 응답 형식
```json
{
  "success": true,
  "message": "재고 업데이트 완료",
  "data": {
    "location": "Building_1F_WC",
    "quantity": 14,
    "status": "normal",
    "last_updated": "2025-9-23 오후 11:36:16"
  }
}
```
