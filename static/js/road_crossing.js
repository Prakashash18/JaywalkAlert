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
    if (!prevPosition || !currentPosition) return false;
    
    // Convert positions to arrays
    const startPoint = [prevPosition.lat, prevPosition.lng];
    const endPoint = [currentPosition.lat, currentPosition.lng];
    
    // Check each road segment for intersection
    for (const segment of roadSegments) {
        if (lineSegmentsIntersect(
            startPoint[0], startPoint[1],
            endPoint[0], endPoint[1],
            segment.coordinates[0][0], segment.coordinates[0][1],
            segment.coordinates[1][0], segment.coordinates[1][1]
        )) {
            // We have an intersection! Check if there's a traffic light nearby
            const crossingPoint = findIntersectionPoint(
                startPoint[0], startPoint[1],
                endPoint[0], endPoint[1],
                segment.coordinates[0][0], segment.coordinates[0][1],
                segment.coordinates[1][0], segment.coordinates[1][1]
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

// Export functions for use in other scripts
window.loadRoadSegments = loadRoadSegments;
window.displayRoadSegments = displayRoadSegments;