// Global variables
let watchId = null;
let map = null;
let userMarker = null;
let trafficLightMarkers = [];

// Define consentGranted once globally
let consentGranted = false;

// Initialize map and show consent modal when page loads
document.addEventListener('DOMContentLoaded', () => {
    // Initialize map centered on Singapore
    map = L.map('map').setView([1.3521, 103.8198], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);

    // Load traffic lights
    loadTrafficLights();

    // Show privacy modal
    const modalElement = document.getElementById('privacyModal');
    const modal = new bootstrap.Modal(modalElement);
    modal.show();
});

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

async function loadTrafficLights() {
    try {
        const response = await fetch('/get_traffic_lights');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const trafficLights = await response.json();

        // Clear existing markers
        trafficLightMarkers.forEach(marker => marker.remove());
        trafficLightMarkers = [];

        // Add markers for each traffic light
        trafficLights.forEach(light => {
            const marker = L.marker([light.lat, light.lon], {
                icon: L.divIcon({
                    className: 'traffic-light-marker',
                    html: '<i class="bi bi-traffic-light-fill text-warning"></i>',
                    iconSize: [20, 20]
                })
            }).addTo(map);
            trafficLightMarkers.push(marker);
        });
    } catch (error) {
        console.error('Error loading traffic lights:', error);
        showError('Failed to load traffic light locations');
    }
}

function startLocationTracking() {
    if (!consentGranted) {
        return;
    }

    if ("geolocation" in navigator) {
        const locationStatus = document.getElementById('locationStatus');
        locationStatus.innerHTML = 'Requesting location access...';
        locationStatus.className = 'alert alert-info';

        const options = {
            enableHighAccuracy: true,
            timeout: 10000,  // Increased timeout for better reliability
            maximumAge: 0
        };

        try {
            // Show instructions for better user experience
            document.getElementById('errorDisplay').classList.add('d-none');
            document.getElementById('detectionResults').classList.remove('d-none');
            
            watchId = navigator.geolocation.watchPosition(
                handlePosition,
                handleLocationError,
                options
            );

        } catch (error) {
            handleLocationError(error);
        }
    } else {
        handleLocationError({ code: 0, message: "Geolocation is not supported by this browser." });
    }
}

async function handlePosition(position) {
    const locationStatus = document.getElementById('locationStatus');
    locationStatus.innerHTML = 'Location tracking active';
    locationStatus.className = 'alert alert-success';

    // Update user marker on map
    const userLatLng = [position.coords.latitude, position.coords.longitude];
    if (!userMarker) {
        userMarker = L.marker(userLatLng, {
            icon: L.divIcon({
                className: 'user-location-marker',
                html: '<i class="bi bi-person-fill text-primary"></i>',
                iconSize: [20, 20]
            })
        }).addTo(map);
    } else {
        userMarker.setLatLng(userLatLng);
    }

    // Center map on user location
    map.setView(userLatLng, 16);

    try {
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude
            })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        updateDetectionDisplay(data);

    } catch (error) {
        console.error('Error:', error);
        showError('Failed to check jaywalking status. Please try again later.');
    }
}

function updateDetectionDisplay(data) {
    const jaywalking_status = document.getElementById('jaywalking-status');
    const traffic_light_info = document.getElementById('traffic-light-info');

    // Update jaywalking status
    if (data.is_jaywalking) {
        jaywalking_status.className = 'alert alert-danger';
        jaywalking_status.innerHTML = 'Warning: Potential jaywalking detected!';
    } else {
        jaywalking_status.className = 'alert alert-success';
        jaywalking_status.innerHTML = 'No jaywalking detected';
    }

    // Update traffic light info
    traffic_light_info.innerHTML = `
        Distance to nearest traffic light: ${data.distance.toFixed(2)} meters<br>
        Traffic Light ID: ${data.nearest_traffic_light_id}
    `;
}

function handleLocationError(error) {
    let errorMessage = 'Location tracking error: ';
    const locationStatus = document.getElementById('locationStatus');
    
    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage += "Location permission denied.";
            locationStatus.innerHTML = 'Please allow location access in your browser settings to use this application.';
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage += "Location information unavailable.";
            locationStatus.innerHTML = 'Unable to retrieve your location. Try moving to an area with better GPS signal or refresh the page.';
            break;
        case error.TIMEOUT:
            errorMessage += "Location request timed out.";
            locationStatus.innerHTML = 'Location request timed out. Please refresh the page and try again.';
            break;
        default:
            errorMessage += error.message || "Unknown error occurred.";
            locationStatus.innerHTML = 'Location error occurred. Please refresh the page and try again.';
    }
    
    locationStatus.className = 'alert alert-danger';
    showError(errorMessage);
}

function showError(message) {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.innerHTML = `
        <strong>${message}</strong>
        <hr>
        <p>Troubleshooting tips:</p>
        <ul>
            <li>Make sure location services are enabled on your device</li>
            <li>Allow location access in your browser settings</li>
            <li>Try using a different browser if the problem persists</li>
            <li>If using a mobile device, try moving to an area with better GPS signal</li>
        </ul>
        <button class="btn btn-primary btn-sm mt-2" onclick="location.reload()">Refresh Page</button>
    `;
    errorDisplay.classList.remove('d-none');
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
    }
});