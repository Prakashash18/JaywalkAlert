
// Road Crossing Detection Module
// Share roadSegments with the main app.js file
if (typeof roadSegments === 'undefined') {
    var roadSegments = [];
}
let crossingPoints = [];

// Load road segments from OpenStreetMap
async function loadRoadSegments(lat, lon, radius = 1000) {
    try {
        console.log(`Loading road segments around (${lat}, ${lon}) with ${radius}m radius...`);
        
        // Define the bounding box (approximately 1km in each direction)
        // 0.009 degrees of latitude ≈ 1km, 0.012 degrees of longitude ≈ 1km at mid-latitudes
        const approxDegreesDelta = radius / 111139;
        const bbox = [
            lon - approxDegreesDelta, 
            lat - approxDegreesDelta,
            lon + approxDegreesDelta, 
            lat + approxDegreesDelta
        ].join(',');
        
        // Query Overpass API for roads
        const query = `
            [out:json];
            (
              way["highway"]["highway"!="footway"]["highway"!="path"]["highway"!="service"]["highway"!="track"]
                (${bbox});
            );
            out body;
            >;
            out skel qt;
        `;
        
        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (!data.elements) {
            console.error("No elements found in the response");
            return [];
        }
        
        // Extract nodes and ways from response
        const nodes = {};
        const ways = [];
        
        data.elements.forEach(element => {
            if (element.type === 'node') {
                nodes[element.id] = {
                    lat: element.lat,
                    lon: element.lon
                };
            } else if (element.type === 'way' && element.tags && element.tags.highway) {
                ways.push(element);
            }
        });
        
        // Convert ways to line segments
        const segments = [];
        ways.forEach(way => {
            const roadName = way.tags.name || 'Unnamed Road';
            const roadType = way.tags.highway || 'unknown';
            
            for (let i = 0; i < way.nodes.length - 1; i++) {
                const nodeA = nodes[way.nodes[i]];
                const nodeB = nodes[way.nodes[i + 1]];
                
                if (nodeA && nodeB) {
                    segments.push({
                        id: `${way.id}-${i}`,
                        roadName: roadName,
                        roadType: roadType,
                        start: [nodeA.lat, nodeA.lon],
                        end: [nodeB.lat, nodeB.lon]
                    });
                }
            }
        });
        
        console.log(`Loaded ${segments.length} road segments`);
        roadSegments = segments;
        
        // Draw the road segments on the map if we have a map instance
        if (window.map) {
            displayRoadSegments();
        }
        
        return segments;
    } catch (error) {
        console.error('Error loading road segments:', error);
        return [];
    }
}

// Display road segments on map
function displayRoadSegments() {
    // Clear any existing road layers
    if (window.roadLayers) {
        window.roadLayers.forEach(layer => layer.remove());
    }
    
    window.roadLayers = [];
    
    // Draw road segments
    roadSegments.forEach(segment => {
        // Color based on road type
        let color = 'gray';
        let weight = 2;
        
        switch(segment.roadType) {
            case 'primary':
                color = '#e74c3c';
                weight = 4;
                break;
            case 'secondary':
                color = '#f39c12';
                weight = 3;
                break;
            case 'tertiary':
                color = '#3498db';
                weight = 2.5;
                break;
            case 'residential':
                color = '#95a5a6';
                weight = 2;
                break;
            default:
                color = '#7f8c8d';
        }
        
        const line = L.polyline([segment.start, segment.end], {
            color: color,
            weight: weight,
            opacity: 0.8
        });
        
        line.bindTooltip(`${segment.roadName || 'Unnamed Road'} (${segment.roadType})`);
        line.addTo(map);
        window.roadLayers.push(line);
    });
    
    console.log(`Displayed ${roadSegments.length} road segments on map`);
}

// Check if user has crossed a road
function checkRoadCrossing(prevPosition, currentPosition) {
    if (!prevPosition || !currentPosition) return false;
    
    // Convert positions to arrays
    const startPoint = [prevPosition.lat, prevPosition.lng];
    const endPoint = [currentPosition.lat, currentPosition.lng];
    
    // Check each road segment for intersection
    for (const segment of roadSegments) {
        if (lineSegmentsIntersect(
            startPoint[0], startPoint[1],
            endPoint[0], endPoint[1],
            segment.start[0], segment.start[1],
            segment.end[0], segment.end[1]
        )) {
            // We have an intersection! Check if there's a traffic light nearby
            const crossingPoint = findIntersectionPoint(
                startPoint[0], startPoint[1],
                endPoint[0], endPoint[1],
                segment.start[0], segment.start[1],
                segment.end[0], segment.end[1]
            );
            
            // Store crossing point for visualization
            if (crossingPoint) {
                crossingPoints.push({
                    point: crossingPoint,
                    timestamp: new Date(),
                    roadName: segment.roadName,
                    segment: segment
                });
                
                // Draw crossing point on map
                drawCrossingPoint(crossingPoint, segment.roadName);
                
                // Check if traffic light was used
                const usedTrafficLight = checkIfTrafficLightUsed(crossingPoint);
                
                if (!usedTrafficLight) {
                    console.log(`Potential jaywalking detected at ${segment.roadName}!`);
                    recordJaywalking(crossingPoint[0], crossingPoint[1], segment.roadName);
                    return {
                        crossed: true,
                        usedTrafficLight: false,
                        roadName: segment.roadName,
                        crossingPoint: crossingPoint
                    };
                } else {
                    console.log(`Road crossed at traffic light at ${segment.roadName}`);
                    return {
                        crossed: true,
                        usedTrafficLight: true,
                        roadName: segment.roadName,
                        crossingPoint: crossingPoint
                    };
                }
            }
        }
    }
    
    return { crossed: false };
}

// Draw a crossing point on the map
function drawCrossingPoint(point, roadName) {
    if (!window.map) return;
    
    const marker = L.circleMarker([point[0], point[1]], {
        radius: 5,
        color: 'red',
        fillColor: '#f03',
        fillOpacity: 0.7,
        weight: 2
    }).addTo(map);
    
    marker.bindPopup(`Crossed: ${roadName}<br>Time: ${new Date().toLocaleTimeString()}`);
    
    // Remove marker after 30 seconds
    setTimeout(() => {
        marker.remove();
    }, 30000);
}

// Check if traffic light was used
function checkIfTrafficLightUsed(crossingPoint) {
    if (!window.allTrafficLights) return false;
    
    // Define "used traffic light" as being within 20 meters of a traffic light
    const MAX_TRAFFIC_LIGHT_DISTANCE = 20; // meters
    
    for (const light of window.allTrafficLights) {
        const distance = calculateDistance(
            crossingPoint[0], crossingPoint[1],
            light.lat, light.lon
        );
        
        if (distance <= MAX_TRAFFIC_LIGHT_DISTANCE) {
            return true;
        }
    }
    
    return false;
}

// Record jaywalking incident to the server
function recordJaywalking(lat, lon, roadName) {
    fetch('/record_jaywalking', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            latitude: lat,
            longitude: lon,
            road_name: roadName
        }),
    })
    .then(response => response.json())
    .then(data => {
        console.log("Jaywalking incident recorded:", data);
        if (data.email_alert_sent) {
            showMessage("Alert sent to your email about crossing without a traffic light");
        }
    })
    .catch(error => {
        console.error('Error recording jaywalking:', error);
    });
}

// Geometric utility functions
function lineSegmentsIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
    // Calculate the direction of the lines
    const uA = ((x4-x3)*(y1-y3) - (y4-y3)*(x1-x3)) / ((y4-y3)*(x2-x1) - (x4-x3)*(y2-y1));
    const uB = ((x2-x1)*(y1-y3) - (y2-y1)*(x1-x3)) / ((y4-y3)*(x2-x1) - (x4-x3)*(y2-y1));
    
    // If uA and uB are between 0-1, lines are colliding
    return (uA >= 0 && uA <= 1 && uB >= 0 && uB <= 1);
}

function findIntersectionPoint(x1, y1, x2, y2, x3, y3, x4, y4) {
    // Calculate the direction of the lines
    const denom = (y4-y3)*(x2-x1) - (x4-x3)*(y2-y1);
    if (denom === 0) return null; // parallel lines
    
    const ua = ((x4-x3)*(y1-y3) - (y4-y3)*(x1-x3)) / denom;
    
    // Return the point of intersection
    return [
        x1 + ua * (x2-x1),
        y1 + ua * (y2-y1)
    ];
}
