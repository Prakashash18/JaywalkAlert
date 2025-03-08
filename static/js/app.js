// Global variables
let map;
let userMarker;
let nearestTrafficLightMarker;
let trafficLightMarkers = [];
let consentGranted = false;
let watchId = null;

// Initialize the map
function initMap() {
    // Create map centered on default location (will be updated with user location)
    map = L.map('map').setView([1.3521, 103.8198], 13); // Default to Singapore

    // Add tile layer (OpenStreetMap)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Load traffic lights after map is initialized
    loadTrafficLights();
}

// Handle privacy consent
function handleAccept() {
    consentGranted = true;

    // Close the modal
    const modal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
    modal.hide();

    // Initialize map and start tracking
    initMap();
    startLocationTracking();
}

function handleDecline() {
    // Show message that app requires location
    document.getElementById('locationStatus').innerHTML = 
        'Location permission is required to use this application. Please reload the page to grant permission.';
    document.getElementById('locationStatus').classList.remove('alert-info');
    document.getElementById('locationStatus').classList.add('alert-warning');

    // Close the modal
    const modal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
    modal.hide();
}

// Show error message
function showError(message) {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.textContent = message;
    errorDisplay.classList.remove('d-none');
    console.error("Error:", message);
}

// Add legend to map
function addLegend() {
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
    } catch (error) {
        showError(`Failed to load traffic lights: ${error.message}`);
    }
}

// Start location tracking
function startLocationTracking() {
    // Update status
    document.getElementById('locationStatus').textContent = 'Location tracking active';
    document.getElementById('locationStatus').classList.remove('alert-warning');
    document.getElementById('locationStatus').classList.add('alert-info');

    // Show detection results container
    document.getElementById('detectionResults').classList.remove('d-none');

    // Check if geolocation is available
    if ('geolocation' in navigator) {
        // Get current position to center map initially
        navigator.geolocation.getCurrentPosition(
            updateUserLocation,
            locationError,
            { enableHighAccuracy: true }
        );

        // Watch position for continuous updates
        watchId = navigator.geolocation.watchPosition(
            updateUserLocation,
            locationError,
            { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 }
        );
    } else {
        locationError({ message: 'Geolocation is not supported by your browser' });
    }
}

// Stop location tracking
function stopLocationTracking() {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;

        // Update status
        document.getElementById('locationStatus').textContent = 'Location tracking stopped';
        document.getElementById('locationStatus').classList.remove('alert-info');
        document.getElementById('locationStatus').classList.add('alert-warning');
    }
}

// Handle location errors
function locationError(error) {
    let errorMessage = 'Location tracking error: ';

    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage += 'Location permission denied.';
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage += 'Location information unavailable.';
            break;
        case error.TIMEOUT:
            errorMessage += 'Location request timed out.';
            break;
        default:
            errorMessage += error.message || 'Unknown error occurred.';
    }

    document.getElementById('locationStatus').textContent = errorMessage;
    document.getElementById('locationStatus').classList.remove('alert-info');
    document.getElementById('locationStatus').classList.add('alert-warning');

    showError(errorMessage);
}

// Update user location marker and check for jaywalking
async function updateUserLocation(position) {
    const userLat = position.coords.latitude;
    const userLon = position.coords.longitude;

    // Center map on user's location if first time
    if (!userMarker) {
        map.setView([userLat, userLon], 16);
    }

    // Update or create user marker
    if (userMarker) {
        userMarker.setLatLng([userLat, userLon]);
    } else {
        userMarker = L.marker([userLat, userLon], {
            icon: L.divIcon({
                className: 'user-marker',
                html: '<i class="bi bi-person-fill text-primary" style="font-size: 20px;"></i>',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            })
        }).addTo(map);
        userMarker.bindPopup('Your location');
    }

    // Check for jaywalking
    try {
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                latitude: userLat,
                longitude: userLon
            })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        // Update jaywalking status
        const statusElement = document.getElementById('jaywalking-status');
        if (data.is_jaywalking) {
            statusElement.textContent = 'Jaywalking detected!';
            statusElement.classList.remove('alert-success');
            statusElement.classList.add('alert-danger');
        } else {
            statusElement.textContent = 'No jaywalking detected';
            statusElement.classList.remove('alert-danger');
            statusElement.classList.add('alert-success');
        }

        // Update traffic light info
        document.getElementById('traffic-light-info').textContent = 
            `Distance to nearest traffic light: ${data.distance.toFixed(2)} meters`;

        // Highlight nearest traffic light
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);

    } catch (error) {
        showError(`Error checking jaywalking: ${error.message}`);
    }
}

// Update marker for nearest traffic light
function updateNearestTrafficLight(lightId, distance) {
    // Remove previous nearest marker if exists
    if (nearestTrafficLightMarker) {
        nearestTrafficLightMarker.remove();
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

        nearestTrafficLightMarker.bindPopup(`Nearest Traffic Light (ID: ${lightId})<br>Distance: ${distance.toFixed(2)} meters`);
    }
}
// Handle accept privacy consent
//function handleAccept() {
//    consentGranted = true;
//    
//    // Hide modal
//    const privacyModal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
//    privacyModal.hide();
//    
//    // Start location tracking
//    startLocationTracking();
//}
//
//Handle decline privacy consent
//function handleDecline() {
//    // Hide modal
//    const privacyModal = bootstrap.Modal.getInstance(document.getElementById('privacyModal'));
//    privacyModal.hide();
//    
//    // Show error message
//    showError('Location tracking requires your consent. Some features may be limited.');
//}

// Handle location tracking error
//function showError(message) {
//    const errorDisplay = document.getElementById('errorDisplay');
//    errorDisplay.textContent = message;
//    errorDisplay.classList.remove('d-none');
//    
//    // Hide after 5 seconds
//    setTimeout(() => {
//        errorDisplay.classList.add('d-none');
//    }, 5000);
//}

document.addEventListener('DOMContentLoaded', function() {
    initMap();
});