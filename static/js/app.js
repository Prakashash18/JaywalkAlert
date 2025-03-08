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
    // Initialize map with Singapore center
    map = L.map('map').setView([1.3521, 103.8198], 13); 

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Load traffic lights from database and plot them on the map
    loadTrafficLights().then(success => {
        if (success) {
            document.getElementById('locationStatus').innerHTML = 'Map initialized with traffic lights. Please allow location access to continue.';
        }
    });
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

    // Update UI to show tracking is starting
    document.getElementById('locationStatus').className = 'alert alert-info';
    document.getElementById('locationStatus').textContent = 'Acquiring location...';
    document.getElementById('detectionResults').classList.remove('d-none');
    document.getElementById('errorDisplay').classList.add('d-none');

    // Clear existing watch
    if (locationWatchId) {
        navigator.geolocation.clearWatch(locationWatchId);
    }

    console.log("Requesting location access...");

    // Simplified approach - try to get current position first
    navigator.geolocation.getCurrentPosition(
        function(position) {
            console.log("Successfully got initial position:", position.coords);

            // Successfully got position, show it on the map
            document.getElementById('locationStatus').className = 'alert alert-success';
            document.getElementById('locationStatus').textContent = 'Location tracking active';

            // Update user marker with initial position
            updateUserMarker(position.coords.latitude, position.coords.longitude);

            // Check jaywalking for initial position
            checkJaywalking(position.coords.latitude, position.coords.longitude);

            // Start continuous watching with more relaxed parameters for better success
            locationWatchId = navigator.geolocation.watchPosition(
                handlePositionUpdate,
                handleLocationError,
                {
                    enableHighAccuracy: false,  // Use less battery, more likely to work
                    timeout: 30000,
                    maximumAge: 10000  // Accept positions up to 10 seconds old
                }
            );
        },
        function(error) {
            console.log("Failed to get initial position:", error);
            handleLocationError(error);
        },
        {
            enableHighAccuracy: false,  // More likely to succeed
            timeout: 10000,
            maximumAge: 60000  // Accept cached positions up to a minute old
        }
    );
}

// Handle successful position update
async function handlePositionUpdate(position) {
    try {
        const userLat = position.coords.latitude;
        const userLon = position.coords.longitude;

        // Log position information
        showDebugInfo(`Received position: ${userLat.toFixed(6)}, ${userLon.toFixed(6)} (accuracy: ${position.coords.accuracy}m)`);

        // Update user marker on map
        updateUserMarker(userLat, userLon);

        // Send position to server to check for jaywalking
        showDebugInfo(`Sending position to server...`);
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
        showDebugInfo(`Server response: nearest light ID ${data.nearest_traffic_light_id}, distance ${data.distance.toFixed(2)}m`);

        // Update UI based on response
        updateDetectionStatus(data.is_jaywalking);
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);
    } catch (error) {
        console.error('Error checking jaywalking:', error);
        showDebugInfo(`Error checking jaywalking: ${error.message || 'Unknown error'}`);
        
        // Show error but don't block UI
        document.getElementById('locationStatus').innerHTML = `
            <div class="alert alert-warning">
                <p>Error checking jaywalking. Please try a test location:</p>
                <button class="btn btn-primary" onclick="setManualLocation(1.3521, 103.8198)">Use Test Location</button>
            </div>
        `;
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
    let troubleshootingTips = '';
    console.log("Location error received:", error);

    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage = "Location permission denied.";
            troubleshootingTips = `
                <ul>
                    <li>Check your browser settings to allow location access for this site</li>
                    <li>Look for the location icon in your browser's address bar</li>
                    <li>Try using a different browser</li>
                </ul>
            `;
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage = "Location information unavailable.";
            troubleshootingTips = `
                <ul>
                    <li>Check if your device's GPS is enabled</li>
                    <li>Try moving to an area with better GPS signal</li>
                    <li>If on mobile, check if location services are enabled in device settings</li>
                    <li>If on desktop, try using a device with built-in GPS</li>
                </ul>
            `;
            break;
        case error.TIMEOUT:
            errorMessage = "Location request timed out.";
            troubleshootingTips = `
                <ul>
                    <li>Check your internet connection</li>
                    <li>Try moving to an area with better GPS signal</li>
                    <li>Try refreshing the page</li>
                </ul>
            `;
            break;
        default:
            errorMessage = `Location error: ${error.message || "Unknown error"}`;
            troubleshootingTips = `
                <ul>
                    <li>Try refreshing the page</li>
                    <li>Check your device's location settings</li>
                    <li>Try using a different browser or device</li>
                </ul>
            `;
    }

    // Add button to manually set location (for testing/demo purposes)
    troubleshootingTips += `
        <div class="mt-3">
            <p><strong>Since location access is not working properly, you can:</strong></p>
            <div class="mb-2">
                <button class="btn btn-sm btn-primary" onclick="attemptLocationAgain()">Try Location Again</button>
            </div>
            <p><strong>Or use a test location:</strong></p>
            <div>
                <button class="btn btn-sm btn-secondary" onclick="setManualLocation(1.3521, 103.8198)">Singapore Center</button>
                <button class="btn btn-sm btn-secondary ms-1" onclick="setManualLocation(1.3099, 103.7775)">Bukit Timah</button>
            </div>
        </div>
    `;

    showError(errorMessage, troubleshootingTips);

    // Update status
    document.getElementById('locationStatus').className = 'alert alert-danger';
    document.getElementById('locationStatus').textContent = errorMessage;
}

// Attempt location access again
function attemptLocationAgain() {
    document.getElementById('errorDisplay').classList.add('d-none');
    document.getElementById('locationStatus').className = 'alert alert-info';
    document.getElementById('locationStatus').textContent = 'Trying to get location again...';

    // Force a high-accuracy request with short timeout to check if location is working
    navigator.geolocation.getCurrentPosition(
        function(position) {
            // Got a position, use it
            console.log("Successfully got position on retry:", position);
            handlePositionUpdate(position);
            startLocationTracking();
        },
        function(error) {
            console.log("Still failed to get location:", error);
            // Show a simplified error message
            document.getElementById('locationStatus').innerHTML = `
                <div class="alert alert-warning">
                    <p>Still having trouble getting your location.</p>
                    <p>For testing purposes, please use one of the test locations below:</p>
                    <div class="mt-2">
                        <button class="btn btn-primary" onclick="setManualLocation(1.3521, 103.8198)">Use Singapore Center</button>
                    </div>
                </div>
            `;
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        }
    );
}

// Display error message
function showError(message, troubleshootingTips = '') {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.innerHTML = `
        <strong>${message}</strong>
        ${troubleshootingTips ? '<hr><h6>Troubleshooting Tips:</h6>' + troubleshootingTips : ''}
        <div class="mt-2">
            <button class="btn btn-sm btn-primary" onclick="location.reload()">Refresh Page</button>
        </div>
    `;
    errorDisplay.classList.remove('d-none');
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

// Debug helper function
function showDebugInfo(message) {
    const debugInfo = document.getElementById('debugInfo');
    const debugContent = document.getElementById('debugContent');

    if (debugInfo && debugContent) {
        debugInfo.style.display = 'block';
        // Add timestamp
        const time = new Date().toLocaleTimeString();
        debugContent.innerHTML += `<div>[${time}] ${message}</div>`;
        // Scroll to bottom
        debugInfo.scrollTop = debugInfo.scrollHeight;
    }

    // Also log to console
    console.log(message);
}

// Check if browser supports geolocation
function checkGeolocationSupport() {
    if ('geolocation' in navigator) {
        showDebugInfo('✓ Geolocation is supported in this browser');
        return true;
    } else {
        showDebugInfo('✗ Geolocation is NOT supported in this browser');
        return false;
    }
}

// Initialize when page is loaded
document.addEventListener('DOMContentLoaded', function() {
    try {
        // Check if we're on HTTPS - geolocation often requires secure context
        if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            console.warn('Geolocation might not work without HTTPS. Consider using HTTPS for better functionality.');
        }

        // Initialize the modal - delay to ensure DOM is fully loaded
        setTimeout(() => {
            try {
                var privacyModal = new bootstrap.Modal(document.getElementById('privacyModal'), {
                    backdrop: 'static',
                    keyboard: false
                });
                privacyModal.show();
            } catch (err) {
                console.error("Error showing modal:", err);
                // Skip modal if it fails, don't block the app
                consentGranted = true;
                initializeApp();
            }
        }, 500);

        // Initialize the map
        initMap();
        
        // Direct initialization to avoid blocking UI
        initializeApp();
    } catch (err) {
        console.error("Error during initialization:", err);
        // Show a recovery UI
        document.getElementById('locationStatus').innerHTML = `
            <div class="alert alert-danger">
                <p>There was an error initializing the app. Please try:</p>
                <button class="btn btn-primary" onclick="location.reload()">Reload Page</button>
                <button class="btn btn-secondary" onclick="setManualLocation(1.3521, 103.8198)">Use Test Location</button>
            </div>
        `;
    }
});

// Separate function for UI initialization to avoid blocking
function initializeApp() {
    // Check geolocation support
    const hasGeolocation = checkGeolocationSupport();

    // Add a visible button to start location tracking
    const locationStatus = document.getElementById('locationStatus');
    locationStatus.innerHTML = `
        <div class="alert alert-info">
            <p>Map initialized with traffic lights.</p>
            <p>To find the nearest traffic light and detect jaywalking, we need your location.</p>
            <div class="mt-2 d-flex flex-wrap gap-2">
                <button id="startLocationButton" class="btn btn-primary">
                    <i class="bi bi-geo-alt"></i> Enable Location Tracking
                </button>
                <button class="btn btn-secondary" onclick="setManualLocation(1.3521, 103.8198)">
                    <i class="bi bi-map"></i> Use Test Location
                </button>
            </div>
            ${!hasGeolocation ? '<div class="text-danger mt-2">Warning: Your browser does not support geolocation</div>' : ''}
        </div>
    `;

    // Make all buttons visible
    if (document.getElementById('findNearestTrafficLight')) {
        document.getElementById('findNearestTrafficLight').classList.remove('d-none');
    }

    // Add event listeners for buttons
    try {
        document.getElementById('refreshTrafficLights').addEventListener('click', function() {
            loadTrafficLights();
        });
        
        document.getElementById('startLocationButton').addEventListener('click', function() {
            consentGranted = true;
            showDebugInfo('User clicked location tracking button');
            startLocationTracking();
        });
        
        document.getElementById('findNearestTrafficLight').addEventListener('click', function() {
            if (userMarker) {
                const position = userMarker.getLatLng();
                checkJaywalking(position.lat, position.lng);
            } else {
                // Just use a test location if no marker exists
                setManualLocation(1.3521, 103.8198);
            }
        });
    } catch (err) {
        console.error("Error setting up event listeners:", err);
    }
}

// Function to manually set location (for testing purposes)
function setManualLocation(lat, lon) {
    if (!map) {
        initMap();
    }

    // Update UI
    document.getElementById('locationStatus').className = 'alert alert-warning';
    document.getElementById('locationStatus').innerHTML = `
        <p>Using manually set location (for testing)</p>
        <div class="mt-2">
            <strong>Test with more locations:</strong><br>
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.3521, 103.8198)">Singapore Center</button>
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.3521, 103.8250)">Orchard Road</button>
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.2833, 103.8333)">Sentosa</button>
        </div>
    `;
    document.getElementById('errorDisplay').classList.add('d-none');
    document.getElementById('detectionResults').classList.remove('d-none');

    // Update map marker
    updateUserMarker(lat, lon);

    // Call the check jaywalking function with manual coordinates
    fetch('/check_jaywalking', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            latitude: lat,
            longitude: lon
        }),
    })
    .then(response => {
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
    })
    .then(data => {
        // Update UI based on response
        updateDetectionStatus(data.is_jaywalking);
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);

        // Log success for debugging
        console.log("Successfully checked jaywalking with manual location:", data);
    })
    .catch(error => {
        console.error('Error checking jaywalking:', error);
        showError(`Error checking jaywalking: ${error.message}`);
    });
}

async function checkJaywalking(latitude, longitude) {
    try {
        const response = await fetch('/check_jaywalking', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ latitude, longitude }),
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        updateDetectionStatus(data.is_jaywalking);
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);
    } catch (error) {
        console.error('Error checking jaywalking:', error);
        showError(`Error checking jaywalking: ${error.message}`);
    }
}