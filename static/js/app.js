
// Global variables
let map;
let userMarker;
let trafficLightMarkers = [];
let nearestTrafficLightMarker;
let locationWatchId;
let consentGranted = false;
let polyline;

// Create map centered on Singapore
function initMap() {
    // Set initial view to Singapore
    map = L.map('map').setView([1.3521, 103.8198], 13);

    // Add OpenStreetMap tiles
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Set map height
    document.getElementById('map').style.height = '500px';
}

function addLegend() {
    // Remove existing legend if present
    const existingLegend = document.querySelector('.legend');
    if (existingLegend) {
        existingLegend.remove();
    }
    
    const legend = L.control({ position: 'bottomright' });

    legend.onAdd = function(map) {
        const div = L.DomUtil.create('div', 'legend');
        div.innerHTML = `
            <div style="margin-bottom: 5px;"><i class="bi bi-traffic-light-fill text-success" style="font-size: 16px;"></i> Traffic Light</div>
            <div style="margin-bottom: 5px;"><i class="bi bi-person-fill text-primary" style="font-size: 16px;"></i> Your Location</div>
            <div><i class="bi bi-exclamation-triangle-fill text-danger" style="font-size: 16px;"></i> Nearest Traffic Light</div>
        `;
        return div;
    };

    legend.addTo(map);
}

// Load traffic lights data from server
async function loadTrafficLights() {
    try {
        const response = await fetch('/get_traffic_lights');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const trafficLights = await response.json();
        console.log(`Loaded ${trafficLights.length} traffic lights`);

        // Clear previous markers
        trafficLightMarkers.forEach(marker => marker.remove());
        trafficLightMarkers = [];

        // Add traffic lights to map
        trafficLights.forEach(light => {
            // Make sure latitude and longitude are valid numbers
            if (typeof light.lat === 'number' && typeof light.lon === 'number') {
                const marker = L.marker([light.lat, light.lon], {
                    icon: L.divIcon({
                        className: 'traffic-light-marker',
                        html: '<i class="bi bi-traffic-light-fill text-success" style="font-size: 20px;"></i>',
                        iconSize: [20, 20],
                        iconAnchor: [10, 10]
                    })
                }).addTo(map);

                marker.lightId = light.id;
                marker.bindPopup(`Traffic Light ID: ${light.id}`);
                trafficLightMarkers.push(marker);
            }
        });

        // Add legend after loading traffic lights
        addLegend();
        
        return true;
    } catch (error) {
        showError(`Failed to load traffic lights: ${error.message}`);
        return false;
    }
}

// Start location tracking
function startLocationTracking() {
    if (!consentGranted) {
        showError("Location tracking requires consent. Please accept the privacy notice.");
        return;
    }

    // Check if geolocation is available in browser
    if (!navigator.geolocation) {
        showError("Geolocation is not supported by your browser");
        return;
    }

    // Update UI to show tracking is active
    document.getElementById('locationStatus').className = 'alert alert-success';
    document.getElementById('locationStatus').textContent = 'Location tracking active';
    document.getElementById('detectionResults').classList.remove('d-none');

    // Clear existing watch
    if (locationWatchId) {
        navigator.geolocation.clearWatch(locationWatchId);
    }

    // Options for more accuracy
    const options = {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
    };

    // Start watching position
    locationWatchId = navigator.geolocation.watchPosition(
        handlePositionUpdate,
        handleLocationError,
        options
    );
}

// Handle successful position update
async function handlePositionUpdate(position) {
    const userLat = position.coords.latitude;
    const userLon = position.coords.longitude;

    // Update user marker on map
    updateUserMarker(userLat, userLon);

    try {
        // Send position to server to check for jaywalking
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                latitude: userLat,
                longitude: userLon
            }),
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        
        // Update UI based on response
        updateDetectionStatus(data.is_jaywalking);
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);
        
    } catch (error) {
        console.error('Error checking jaywalking:', error);
        showError(`Error checking jaywalking: ${error.message}`);
    }
}

// Update user marker on map
function updateUserMarker(lat, lon) {
    // If marker already exists, just update position
    if (userMarker) {
        userMarker.setLatLng([lat, lon]);
    } else {
        // Create new marker with custom icon
        userMarker = L.marker([lat, lon], {
            icon: L.divIcon({
                className: 'user-marker',
                html: '<i class="bi bi-person-fill text-primary" style="font-size: 20px;"></i>',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            })
        }).addTo(map);
        
        // Center map on user's location
        map.setView([lat, lon], 18);
    }
}

// Update the nearest traffic light marker and info
function updateNearestTrafficLight(lightId, distance) {
    // Remove previous nearest marker if exists
    if (nearestTrafficLightMarker) {
        nearestTrafficLightMarker.remove();
    }
    
    // Remove previous polyline if exists
    if (polyline) {
        polyline.remove();
    }

    // Find the traffic light marker with matching ID
    const matchingMarker = trafficLightMarkers.find(marker => marker.lightId === lightId);

    if (matchingMarker) {
        const position = matchingMarker.getLatLng();

        // Create new marker at same position but with different icon
        nearestTrafficLightMarker = L.marker([position.lat, position.lng], {
            icon: L.divIcon({
                className: 'nearest-traffic-light-marker',
                html: '<i class="bi bi-exclamation-triangle-fill text-danger" style="font-size: 20px;"></i>',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            })
        }).addTo(map);
        
        // Draw a line between user and nearest traffic light
        if (userMarker) {
            polyline = L.polyline([
                userMarker.getLatLng(),
                [position.lat, position.lng]
            ], {
                color: 'red',
                weight: 3,
                opacity: 0.7,
                dashArray: '10, 10'
            }).addTo(map);
        }

        // Update distance info in UI
        document.getElementById('traffic-light-info').textContent = 
            `Distance to nearest traffic light: ${distance.toFixed(2)} meters`;
    } else {
        document.getElementById('traffic-light-info').textContent = 
            `Nearest traffic light not found (ID: ${lightId})`;
    }
}

// Update jaywalking detection status
function updateDetectionStatus(isJaywalking) {
    const statusElement = document.getElementById('jaywalking-status');
    
    if (isJaywalking) {
        statusElement.className = 'alert alert-danger';
        statusElement.textContent = 'Potential jaywalking detected!';
    } else {
        statusElement.className = 'alert alert-success';
        statusElement.textContent = 'No jaywalking detected';
    }
}

// Handle location error
function handleLocationError(error) {
    let errorMessage;
    
    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage = "Location permission denied. Please enable location services.";
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage = "Location information unavailable.";
            break;
        case error.TIMEOUT:
            errorMessage = "Location request timed out.";
            break;
        default:
            errorMessage = `Location error: ${error.message}`;
    }
    
    showError(errorMessage);
}

// Display error message
function showError(message) {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.textContent = message;
    errorDisplay.classList.remove('d-none');
    
    // Make status alert show error
    document.getElementById('locationStatus').className = 'alert alert-danger';
    document.getElementById('locationStatus').textContent = message;
}

// Handle privacy consent
function handleAccept() {
    consentGranted = true;
    bootstrap.Modal.getInstance(document.getElementById('privacyModal')).hide();
    
    // Initialize map
    initMap();
    
    // First load traffic lights
    loadTrafficLights().then(success => {
        if (success) {
            // Then start location tracking
            startLocationTracking();
        }
    });
}

function handleDecline() {
    bootstrap.Modal.getInstance(document.getElementById('privacyModal')).hide();
    showError("Location tracking requires consent. Application functionality is limited.");
    
    // Still initialize map but don't track location
    initMap();
    loadTrafficLights();
}

// Initialize when page is loaded
document.addEventListener('DOMContentLoaded', function() {
    // Privacy modal is shown by the HTML code
});
