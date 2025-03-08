// Global variables
let map;
let userMarker = null;
let distanceCircle = null;
let trafficLightMarkers = [];
let nearestTrafficLightMarker = null;
let watchId = null;
let consentGranted = false;

// Initialize the map
document.addEventListener('DOMContentLoaded', function() {
    // Create map
    map = L.map('map').setView([1.3521, 103.8198], 13); // Default to Singapore

    // Add tile layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);

    // Load traffic lights data
    loadTrafficLights();

    // Add legend to map
    addLegend();
});

// Load traffic lights data from server
async function loadTrafficLights() {
    try {
        const response = await fetch('/get_traffic_lights');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const trafficLights = await response.json();

        // Add traffic lights to map
        trafficLights.forEach(light => {
            const marker = L.marker([light.latitude, light.longitude], {
                icon: L.divIcon({
                    className: 'traffic-light-marker',
                    html: '<i class="bi bi-signpost-2-fill text-success" style="font-size: 20px;"></i>',
                    iconSize: [20, 20],
                    iconAnchor: [10, 10]
                })
            }).addTo(map);

            marker.lightId = light.id;
            marker.bindPopup(`Traffic Light ID: ${light.id}`);
            trafficLightMarkers.push(marker);
        });
    } catch (error) {
        showError(`Failed to load traffic lights: ${error.message}`);
    }
}

// Start location tracking
function startLocationTracking() {
    if (!consentGranted) {
        return;
    }

    document.getElementById('locationStatus').innerHTML = 'Location tracking active';
    document.getElementById('locationStatus').className = 'alert alert-success';
    document.getElementById('detectionResults').classList.remove('d-none');

    if ("geolocation" in navigator) {
        // Get initial location
        navigator.geolocation.getCurrentPosition(
            position => {
                updateLocation(position);
                document.getElementById('locationStatus').innerHTML = 'Location tracking active';
                document.getElementById('locationStatus').className = 'alert alert-success';
            },
            error => {
                handleLocationError(error);
            },
            {
                enableHighAccuracy: true,
                timeout: 30000, // Increased timeout
                maximumAge: 0
            }
        );

        // Start watching location
        watchId = navigator.geolocation.watchPosition(
            position => {
                updateLocation(position);
                document.getElementById('locationStatus').innerHTML = 'Location tracking active';
                document.getElementById('locationStatus').className = 'alert alert-success';
            },
            error => {
                handleLocationError(error);
            },
            {
                enableHighAccuracy: true,
                timeout: 30000, // Increased timeout
                maximumAge: 5000
            }
        );
    } else {
        showError("Geolocation is not supported by your browser");
    }
}

// Update user's location on the map and check for jaywalking
async function updateLocation(position) {
    const { latitude, longitude } = position.coords;

    // Update user marker
    if (userMarker) {
        userMarker.setLatLng([latitude, longitude]);
    } else {
        userMarker = L.marker([latitude, longitude], {
            icon: L.divIcon({
                className: 'user-marker',
                html: '<i class="bi bi-person-fill text-primary" style="font-size: 24px;"></i>',
                iconSize: [24, 24],
                iconAnchor: [12, 12]
            })
        }).addTo(map);

        // Center map on user location with zoom level 16
        map.setView([latitude, longitude], 16);
    }

    // Check for jaywalking
    try {
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                latitude,
                longitude
            })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        // Update the UI with the results
        updateJaywalkingStatus(data);
        updateTrafficLightInfo(data);
        updateDistanceCircle(latitude, longitude, data.distance_to_nearest);

        // Highlight the nearest traffic light
        if (data.nearest_light_id) {
            highlightNearestTrafficLight(data.nearest_light_id);
        }
    } catch (error) {
        showError(`Failed to check jaywalking: ${error.message}`);
    }
}

// Update traffic light information
function updateTrafficLightInfo(data) {
    const trafficLightInfo = document.getElementById('traffic-light-info');

    if (data.distance_to_nearest !== null) {
        trafficLightInfo.innerHTML = `Distance to nearest traffic light: ${data.distance_to_nearest.toFixed(2)} meters`;
    } else {
        trafficLightInfo.innerHTML = 'No traffic lights found nearby';
    }
}

// Update jaywalking status
function updateJaywalkingStatus(data) {
    const statusElement = document.getElementById('jaywalking-status');

    if (data.is_jaywalking) {
        statusElement.textContent = 'Potential jaywalking detected!';
        statusElement.className = 'alert alert-danger';
    } else {
        statusElement.textContent = 'No jaywalking detected';
        statusElement.className = 'alert alert-success';
    }
}

// Update distance circle
function updateDistanceCircle(lat, lng, radius) {
    // Remove existing circle
    if (distanceCircle) {
        distanceCircle.remove();
    }

    // Add new circle
    distanceCircle = L.circle([lat, lng], {
        radius: radius,
        fillColor: '#3388ff',
        fillOpacity: 0.1,
        color: '#3388ff',
        weight: 2
    }).addTo(map);
}

// Highlight the nearest traffic light
function highlightNearestTrafficLight(lightId) {
    // Reset previous highlight
    if (nearestTrafficLightMarker) {
        nearestTrafficLightMarker.remove();
    }

    // Find the traffic light marker
    const trafficLight = trafficLightMarkers.find(marker => marker.lightId === lightId);

    if (trafficLight) {
        const latlng = trafficLight.getLatLng();

        // Create a highlighted marker
        nearestTrafficLightMarker = L.marker([latlng.lat, latlng.lng], {
            icon: L.divIcon({
                className: 'nearest-traffic-light-marker',
                html: '<i class="bi bi-exclamation-triangle-fill text-danger" style="font-size: 20px;"></i>',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            })
        }).addTo(map);

        nearestTrafficLightMarker.bindPopup(`Nearest Traffic Light ID: ${lightId}`);
    }
}

// Handle location tracking error
function handleLocationError(error) {
    let errorMsg;

    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMsg = "Location permission denied. Please enable location services and refresh the page.";
            break;
        case error.POSITION_UNAVAILABLE:
            errorMsg = "Location information unavailable. Please try again.";
            break;
        case error.TIMEOUT:
            errorMsg = "Location request timed out. Please try again.";
            break;
        default:
            errorMsg = `Location error: ${error.message}`;
    }

    showError(errorMsg);
}

// Display error message
function showError(message) {
    const errorElement = document.getElementById('errorDisplay');
    errorElement.textContent = message;
    errorElement.classList.remove('d-none');

    document.getElementById('locationStatus').innerHTML = message;
    document.getElementById('locationStatus').className = 'alert alert-danger';
}

// Stop location tracking
function stopLocationTracking() {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
    }

    if (userMarker) {
        userMarker.remove();
        userMarker = null;
    }

    if (distanceCircle) {
        distanceCircle.remove();
        distanceCircle = null;
    }

    if (nearestTrafficLightMarker) {
        nearestTrafficLightMarker.remove();
        nearestTrafficLightMarker = null;
    }
}

function addLegend() {
    const legend = L.control({ position: 'bottomright' });

    legend.onAdd = function(map) {
        const div = L.DomUtil.create('div', 'info legend');
        div.style.backgroundColor = 'white';
        div.style.padding = '10px';
        div.style.borderRadius = '5px';
        div.style.border = '1px solid #ccc';

        div.innerHTML = `
            <div style="margin-bottom: 5px;"><strong>Legend</strong></div>
            <div style="display: flex; align-items: center; margin-bottom: 5px;">
                <i class="bi bi-signpost-2-fill text-success" style="font-size: 16px; margin-right: 5px;"></i> Pedestrian Signal
            </div>
            <div style="display: flex; align-items: center; margin-bottom: 5px;">
                <i class="bi bi-person-fill text-primary" style="font-size: 16px; margin-right: 5px;"></i> Your Location
            </div>
            <div style="display: flex; align-items: center; margin-bottom: 5px;">
                <i class="bi bi-exclamation-triangle-fill text-danger" style="font-size: 16px; margin-right: 5px;"></i> Nearest Traffic Light
            </div>
            <div style="display: flex; align-items: center;">
                <div style="width: 15px; height: 15px; border-radius: 50%; border: 2px solid #3388ff; margin-right: 5px;"></div> Distance Circle
            </div>
        `;

        return div;
    };

    legend.addTo(map);
}

// Handle accept button click
function handleAccept() {
    const modalElement = document.getElementById('privacyModal');
    const modal = bootstrap.Modal.getInstance(modalElement);
    if (modal) {
        modal.hide();
        consentGranted = true;
        startLocationTracking();
    }
}

// Handle decline button click
function handleDecline() {
    const modalElement = document.getElementById('privacyModal');
    const modal = bootstrap.Modal.getInstance(modalElement);
    if (modal) {
        modal.hide();
        document.getElementById('locationStatus').innerHTML =
            'Location tracking disabled. Please refresh the page to enable location tracking.';
        document.getElementById('locationStatus').className = 'alert alert-warning';
    }
}