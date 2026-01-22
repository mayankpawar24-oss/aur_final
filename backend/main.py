from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import random
from datetime import datetime, timedelta

app = FastAPI()

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mock data
MINES = [
    {"id": "m1", "name": "Jharia Coal Fields", "region": "Jharkhand", "lat": 23.8081, "lng": 84.8385},
    {"id": "m2", "name": "Singrauli Complex", "region": "Madhya Pradesh", "lat": 24.2002, "lng": 82.6915},
    {"id": "m3", "name": "Talcher Coalfield", "region": "Odisha", "lat": 20.5937, "lng": 85.2123},
    {"id": "m4", "name": "Korba Coalfield", "region": "Chhattisgarh", "lat": 22.3594, "lng": 82.6855},
]

class AnalyzeRequest(BaseModel):
    mine_id: str
    start_date: str
    end_date: str

@app.get("/api/mines")
async def get_mines():
    return {"mines": MINES}

@app.post("/api/analyze")
async def analyze(request: AnalyzeRequest):
    # Mock analysis data
    mine = next((m for m in MINES if m["id"] == request.mine_id), MINES[0])

    # Generate mock data based on mine
    random.seed(hash(request.mine_id + request.start_date))

    # Mock statistics
    total_legal_area = random.uniform(50, 200)
    total_nogo_area = random.uniform(10, 50)
    violation_count = random.randint(0, 10)
    max_nogo_area = random.uniform(5, 20)

    # Mock time series (12 months)
    dates = []
    legal_excavated = []
    nogo_excavated = []

    start = datetime.fromisoformat(request.start_date + "-01")
    for i in range(12):
        date = start + timedelta(days=i*30)
        dates.append(date.strftime("%Y-%m-%d"))
        legal_excavated.append(round(random.uniform(1, 10), 2))
        nogo_excavated.append(round(random.uniform(0, 3), 2))

    # Mock map layers
    map_layers = {
        "legal_boundary": {
            "geometry": {
                "coordinates": [[
                    [20 + random.random()*10, 15 + random.random()*10],
                    [78 + random.random()*10, 18 + random.random()*10],
                    [85 + random.random()*10, 65 + random.random()*10],
                    [75 + random.random()*10, 88 + random.random()*10],
                    [28 + random.random()*10, 85 + random.random()*10],
                    [15 + random.random()*10, 48 + random.random()*10],
                ]]
            }
        },
        "no_go_zone": {
            "features": [
                {
                    "geometry": {
                        "coordinates": [[
                            [52 + random.random()*10, 30 + random.random()*10],
                            [72 + random.random()*10, 35 + random.random()*10],
                            [70 + random.random()*10, 52 + random.random()*10],
                            [50 + random.random()*10, 48 + random.random()*10],
                        ]]
                    }
                }
            ]
        },
        "excavation_mask": {
            "geometry": {
                "coordinates": [[
                    [42 + random.random()*5, 42 + random.random()*5],
                    [58 + random.random()*5, 68 + random.random()*5],
                    [35 + random.random()*5, 38 + random.random()*5],
                ]]
            }
        }
    }

    # Mock alerts
    alerts = []
    for i in range(violation_count):
        alerts.append({
            "id": f"alert_{i}",
            "title": f"Violation Detected #{i+1}",
            "description": f"Unauthorized excavation in no-go zone area {random.randint(1,5)}",
            "severity": random.choice(["high", "medium", "low"]),
            "timestamp": (datetime.now() - timedelta(hours=random.randint(1, 24))).isoformat()
        })

    # Mock violations for map
    violations = []
    for i in range(violation_count):
        violations.append({
            "x": 50 + random.random()*20,
            "y": 40 + random.random()*30
        })

    # --- ENHANCED USPs: Derive confidence-aware metrics ---
    
    # 1. Detection Confidence (based on temporal consistency)
    # Calculate standard deviation of no-go excavation - lower variance = higher confidence
    if len(nogo_excavated) > 1:
        nogo_variance = sum((x - sum(nogo_excavated)/len(nogo_excavated))**2 for x in nogo_excavated) / len(nogo_excavated)
        nogo_std = nogo_variance ** 0.5
        # Normalize to confidence: low std = high confidence
        confidence_score = max(0, min(100, 100 - (nogo_std * 15)))
        confidence_level = "High" if confidence_score > 70 else "Medium" if confidence_score > 40 else "Low"
    else:
        confidence_score = 50
        confidence_level = "Medium"
    
    # 2. Early Warning Indicator (trend analysis toward no-go zones)
    # Check if recent no-go activity is increasing
    early_warning = False
    warning_message = None
    if len(nogo_excavated) >= 3:
        recent_avg = sum(nogo_excavated[-3:]) / 3
        earlier_avg = sum(nogo_excavated[:3]) / 3 if len(nogo_excavated) > 3 else 0
        if recent_avg > earlier_avg * 1.3:  # 30% increase threshold
            early_warning = True
            warning_message = "Potential encroachment trend detected"
    
    # 3. Dominant Expansion Direction (based on centroid movement)
    # Simulate centroid movement over time
    initial_centroid_x = 45 + random.random()*5
    initial_centroid_y = 45 + random.random()*5
    final_centroid_x = initial_centroid_x + random.uniform(-8, 8)
    final_centroid_y = initial_centroid_y + random.uniform(-8, 8)
    
    dx = final_centroid_x - initial_centroid_x
    dy = final_centroid_y - initial_centroid_y
    
    # Determine dominant direction
    if abs(dx) < 1 and abs(dy) < 1:
        dominant_direction = "Stable"
    else:
        # Cardinal + ordinal directions
        angle = random.uniform(0, 360)
        directions = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"]
        idx = int((angle + 22.5) / 45) % 8
        dominant_direction = directions[idx]
    
    expansion_vector = {
        "direction": dominant_direction,
        "magnitude_m": round(((dx**2 + dy**2)**0.5) * 10, 1)  # Convert to meters
    }
    
    # 4. Mining Intensity Index (normalized activity)
    total_excavated = sum(legal_excavated)
    mining_intensity_index = min(1.0, round(total_excavated / total_legal_area, 3)) if total_legal_area > 0 else 0
    
    return {
        "mine_id": request.mine_id,
        "actual_start_date": request.start_date,
        "actual_end_date": request.end_date,
        "statistics": {
            "total_legal_area_ha": round(total_legal_area, 2),
            "total_nogo_area_ha": round(total_nogo_area, 2),
            "violation_count": violation_count,
            "max_nogo_area_ha": round(max_nogo_area, 2)
        },
        "enhanced_metrics": {
            "detection_confidence": {
                "score": round(confidence_score, 1),
                "level": confidence_level
            },
            "early_warning": {
                "active": early_warning,
                "message": warning_message
            },
            "expansion_vector": expansion_vector,
            "mining_intensity_index": mining_intensity_index
        },
        "time_series": {
            "dates": dates,
            "legal_excavated_area": legal_excavated,
            "no_go_excavated_area": nogo_excavated
        },
        "map_layers": map_layers,
        "alerts": alerts,
        "violations": violations
    }

@app.get("/health")
async def health():
    return {"status": "ok"}
