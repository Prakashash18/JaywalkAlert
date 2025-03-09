// Road Crossing Detection Module
// Share roadSegments with the main app.js file
if (typeof roadSegments === 'undefined') {
    var roadSegments = [];
}
// Use the existing roadLayers array if defined, otherwise create it
if (typeof roadLayers === 'undefined') {
    var roadLayers = []; // Array to store road segment layers
}

/**
 * Load road segments from OpenStreetMap within a specified radius
 * @param {number} lat - Latitude of center point
 * @param {number} lon - Longitude of center point
 * @param {number} radius - Radius in meters
 * @returns {Promise<Array>} - Promise resolving to array of road segments
 */
async function loadRoadSegments(lat, lon, radius) {
    try {
        console.log(`Loading road segments within ${radius}m of (${lat}, ${lon})`);

        // Overpass API query to get roads within radius
        const query = `
            [out:json];
            (
              way["highway"](around:${radius},${lat},${lon});
            );
            out body;
            >;
            out skel qt;
        `;

        console.log("Sending Overpass API request:", query);
        
        // Make request to Overpass API
        const response = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            body: query,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("Overpass API error response:", errorText);
            throw new Error(`HTTP error! status: ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        console.log('OSM Data received:', data);
        // Process the OSM data to extract road segments
        const nodes = {};
        const ways = [];

        // First, extract all nodes and ways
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
                        coordinates: [
                            [nodeA.lat, nodeA.lon],
                            [nodeB.lat, nodeB.lon]
                        ]
                    });
                }
            }
        });

        console.log(`Loaded ${segments.length} road segments`);
        roadSegments = segments;

        return segments;
    } catch (error) {
        console.error('Error loading road segments:', error);
        return [];
    }
}

/**
 * Display road segments on the map
 */
function displayRoadSegments() {
    if (!window.map) {
        console.error('Map not initialized');
        return;
    }

    // Clear existing road layers
    if (window.roadLayers) {
        window.roadLayers.forEach(layer => layer.remove());
    }

    window.roadLayers = [];

    // Color roads based on their type
    const getColor = (roadType) => {
        switch(roadType) {
            case 'motorway': return '#e892a2';
            case 'trunk': return '#f9b29c';
            case 'primary': return '#fcd6a4';
            case 'secondary': return '#f7fabf';
            case 'tertiary': return '#b5d2f7';
            case 'residential': return '#b8c4b8';
            default: return '#b8c4b8';
        }
    };

    // Add each road segment to the map
    roadSegments.forEach(segment => {
        const color = getColor(segment.roadType);
        const polyline = L.polyline(segment.coordinates, { 
            color: color, 
            weight: 3,
            opacity: 0.8
        }).addTo(map);

        // Add popup with road information
        polyline.bindPopup(`
            <strong>${segment.roadName}</strong><br>
            Type: ${segment.roadType}
        `);

        window.roadLayers.push(polyline);
    });

    // Add road type legend if not already added
    if (!window.roadLegend) {
        const legend = L.control({ position: 'bottomleft' });

        legend.onAdd = function(map) {
            const div = L.DomUtil.create('div', 'road-legend');
            div.innerHTML = `
                <h6>Road Types</h6>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #e892a2;"></div>
                    <span>Motorway</span>
                </div>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #f9b29c;"></div>
                    <span>Trunk</span>
                </div>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #fcd6a4;"></div>
                    <span>Primary</span>
                </div>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #f7fabf;"></div>
                    <span>Secondary</span>
                </div>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #b5d2f7;"></div>
                    <span>Tertiary</span>
                </div>
                <div class="road-legend-item">
                    <div class="road-legend-color" style="background: #b8c4b8;"></div>
                    <span>Residential/Other</span>
                </div>
            `;
            return div;
        };

        legend.addTo(map);
        window.roadLegend = legend;
    }

    console.log(`Displayed ${window.roadLayers.length} road segments on map`);
}

let crossingPoints = [];

// Check if user has crossed a road
function checkRoadCrossing(prevPosition, currentPosition) {
    if (!prevPosition || !currentPosition) return { crossed: false };
    
    console.log("Checking road crossing between:", 
                `(${prevPosition.lat.toFixed(6)}, ${prevPosition.lng.toFixed(6)})`,
                `and (${currentPosition.lat.toFixed(6)}, ${currentPosition.lng.toFixed(6)})`);
    
    // Convert positions to arrays
    const startPoint = [prevPosition.lat, prevPosition.lng];
    const endPoint = [currentPosition.lat, currentPosition.lng];
    
    // First check if we have traffic light data
    if (!window.allTrafficLights || window.allTrafficLights.length === 0) {
        console.warn("No traffic light data available for jaywalking detection");
        return { crossed: false };
    }
    
    // Get roads with traffic lights nearby
    const roadsWithTrafficLights = new Set();
    
    // Pre-filter roads with traffic lights
    for (const segment of roadSegments) {
        // Skip small residential roads unless explicitly looking for them
        if (segment.roadType === 'residential' || segment.roadType === 'service') {
            continue;
        }
        
        // Check if any traffic light is near this road segment
        let hasNearbyTrafficLight = false;
        for (const light of window.allTrafficLights) {
            // Check distance from traffic light to road segment
            const distanceToSegment = distanceToLineSegment(
                light.lat, light.lon,
                segment.coordinates[0][0], segment.coordinates[0][1],
                segment.coordinates[1][0], segment.coordinates[1][1]
            );
            
            if (distanceToSegment <= 30) { // 30 meters threshold
                hasNearbyTrafficLight = true;
                roadsWithTrafficLights.add(segment.id);
                break;
            }
        }
    }
    
    console.log(`Found ${roadsWithTrafficLights.size} roads with nearby traffic lights`);
    
    // Check for intersection with roads that have traffic lights
    for (const segment of roadSegments) {
        // Skip if this road doesn't have traffic lights nearby
        if (!roadsWithTrafficLights.has(segment.id)) {
            continue;
        }
        
        // Check for intersection
        if (lineSegmentsIntersect(
            startPoint[0], startPoint[1],
            endPoint[0], endPoint[1],
            segment.coordinates[0][0], segment.coordinates[0][1],
            segment.coordinates[1][0], segment.coordinates[1][1]
        )) {
            console.log(`Detected intersection with road: ${segment.roadName}`);
            
            // Calculate the exact crossing point
            const crossingPoint = findIntersectionPoint(
                startPoint[0], startPoint[1],
                endPoint[0], endPoint[1],
                segment.coordinates[0][0], segment.coordinates[0][1],
                segment.coordinates[1][0], segment.coordinates[1][1]
            );
            
            // Store and visualize crossing point
            if (crossingPoint) {
                console.log(`Crossing point: (${crossingPoint[0].toFixed(6)}, ${crossingPoint[1].toFixed(6)})`);
                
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
                    console.log(`⚠️ Potential jaywalking detected at ${segment.roadName}!`);
                    recordJaywalking(crossingPoint[0], crossingPoint[1], segment.roadName);
                    return {
                        crossed: true,
                        usedTrafficLight: false,
                        roadName: segment.roadName,
                        crossingPoint: crossingPoint
                    };
                } else {
                    console.log(`✅ Road crossed at traffic light at ${segment.roadName}`);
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
    // Handle edge cases - check if lines are parallel
    const denominator = ((y4-y3)*(x2-x1) - (x4-x3)*(y2-y1));
    if (denominator === 0) {
        return false; // Lines are parallel
    }
    
    // Calculate the direction of the lines
    const uA = ((x4-x3)*(y1-y3) - (y4-y3)*(x1-x3)) / denominator;
    const uB = ((x2-x1)*(y1-y3) - (y2-y1)*(x1-x3)) / denominator;
    
    // If uA and uB are between 0-1, lines are colliding
    return (uA >= 0 && uA <= 1 && uB >= 0 && uB <= 1);
}

// Calculate the minimum distance from a point to a line segment
function distanceToLineSegment(px, py, x1, y1, x2, y2) {
    const A = px - x1;
    const B = py - y1;
    const C = x2 - x1;
    const D = y2 - y1;

    const dot = A * C + B * D;
    const lenSq = C * C + D * D;
    let param = -1;
    
    if (lenSq !== 0) // in case of 0 length line
        param = dot / lenSq;

    let xx, yy;

    if (param < 0) {
        xx = x1;
        yy = y1;
    } else if (param > 1) {
        xx = x2;
        yy = y2;
    } else {
        xx = x1 + param * C;
        yy = y1 + param * D;
    }

    const dx = px - xx;
    const dy = py - yy;
    
    // Convert to meters using a rough approximation (111,139 meters per degree)
    return Math.sqrt(dx * dx + dy * dy) * 111139;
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

// Export functions for use in other scripts
window.loadRoadSegments = loadRoadSegments;
window.displayRoadSegments = displayRoadSegments;