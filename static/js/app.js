
// Global variables
let map;
let userMarker;
let distanceCircle;
let nearestTrafficLightMarker;
let trafficLightMarkers = [];
let consentGranted = false;
let locationWatchId = null;

// Initialize the map
document.addEventListener('DOMContentLoaded', function() {
    // Create map
    map = L.map('map').setView([1.3521, 103.8198], 13); // Default to Singapore

    // Add tile layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors | © OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);

    // Load traffic lights data
    loadTrafficLights();
});

// Add legend to the map
function addLegend() {
    const legend = L.control({ position: 'bottomright' });
    
    legend.onAdd = function(map) {
        const div = L.DomUtil.create('div', 'legend');
        div.innerHTML = `
            <div style="margin-bottom: 5px;"><i class="bi bi-signpost-2-fill text-success" style="font-size: 16px;"></i> Traffic Light</div>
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
        
        // Clear previous markers
        trafficLightMarkers.forEach(marker => marker.remove());
        trafficLightMarkers = [];

        // Add traffic lights to map
        trafficLights.forEach(light => {
            // Make sure latitude and longitude are valid numbers
            if (typeof light.latitude === 'number' && typeof light.longitude === 'number') {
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
            }
        });
        
        // Add legend after loading traffic lights
        addLegend();
    } catch (error) {
        showError(`Failed to load traffic lights: ${error.message}`);
    }
}

// Start location tracking
function startLocationTracking() {
    const locationStatus = document.getElementById('locationStatus');
    locationStatus.textContent = 'Location tracking active';
    locationStatus.className = 'alert alert-success';
    
    document.getElementById('detectionResults').classList.remove('d-none');
    
    // Check if geolocation is available
    if (!navigator.geolocation) {
        showError('Geolocation is not supported by your browser');
        return;
    }
    
    const options = {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
    };
    
    // Start watching position
    locationWatchId = navigator.geolocation.watchPosition(
        handlePositionSuccess,
        handlePositionError,
        options
    );
}

// Handle successful position update
function handlePositionSuccess(position) {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    
    // Update user marker on map
    updateUserPosition(latitude, longitude);
    
    // Check for jaywalking
    checkJaywalking(latitude, longitude);
}

// Handle position error
function handlePositionError(error) {
    let errorMessage = 'Location tracking error: ';
    
    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage += 'Permission denied.';
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage += 'Location information unavailable.';
            break;
        case error.TIMEOUT:
            errorMessage += 'Location request timed out.';
            break;
        default:
            errorMessage += 'Unknown error.';
            break;
    }
    
    showError(errorMessage);
}

// Update user position on map
function updateUserPosition(lat, lng) {
    // Remove existing marker
    if (userMarker) {
        userMarker.remove();
    }
    
    // Add new marker
    userMarker = L.marker([lat, lng], {
        icon: L.divIcon({
            className: 'user-marker',
            html: '<i class="bi bi-person-fill text-primary" style="font-size: 20px;"></i>',
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        })
    }).addTo(map);
    
    userMarker.bindPopup('Your current position');
    
    // Center map on user
    map.setView([lat, lng], 17);
}

// Check for jaywalking
async function checkJaywalking(lat, lng) {
    try {
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                latitude: lat,
                longitude: lng
            })
        });
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        // Update UI
        updateJaywalkingStatus(data);
        updateTrafficLightInfo(data);
        
        // Highlight nearest traffic light
        if (data.nearest_light_id) {
            highlightNearestTrafficLight(data.nearest_light_id);
        }
        
        // Update distance circle
        if (data.distance_to_nearest !== null) {
            updateDistanceCircle(lat, lng, data.distance_to_nearest);
        }
    } catch (error) {
        showError(`Failed to check jaywalking: ${error.message}`);
    }
}

// Update traffic light info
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
function showError(message) {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.textContent = message;
    errorDisplay.classList.remove('d-none');
    
    // Hide after 5 seconds
    setTimeout(() => {
        errorDisplay.classList.add('d-none');
    }, 5000);
}

// Handle accept privacy consent
function handleAccept() {
    consentGranted = true;
    
    // Hide modal
    const privacyModal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
    privacyModal.hide();
    
    // Start location tracking
    startLocationTracking();
}

// Handle decline privacy consent
function handleDecline() {
    // Hide modal
    const privacyModal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
    privacyModal.hide();
    
    // Show error message
    showError('Location tracking requires your consent. Some features may be limited.');
}
