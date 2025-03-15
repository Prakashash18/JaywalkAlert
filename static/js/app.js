// Global variables
let map;
let userMarker;
let trafficLightMarkers = [];
let nearestTrafficLightMarker;
let locationWatchId;
let consentGranted = false;
let polyline;
let previousPosition = null;
let roadDetectionActive = false;
let isSimulationMode = false;
let simulationStepSize = 0.0001; // Roughly 10 meters at equator

// Simulation mode functions
function moveUser(direction) {
    if (!userMarker || !isSimulationMode) return;
    
    const currentPos = userMarker.getLatLng();
    let newLat = currentPos.lat;
    let newLng = currentPos.lng;
    
    switch(direction) {
        case 'up': newLat += simulationStepSize; break;
        case 'down': newLat -= simulationStepSize; break;
        case 'left': newLng -= simulationStepSize; break;
        case 'right': newLng += simulationStepSize; break;
    }
    
    // Create a simulated position object
    const simulatedPosition = {
        coords: {
            latitude: newLat,
            longitude: newLng,
            accuracy: 10
        },
        timestamp: Date.now()
    };
    
    // Use the regular position handler
    handlePositionUpdate(simulatedPosition);
}

// Mode switching handler
document.addEventListener('DOMContentLoaded', function() {
    const liveMode = document.getElementById('liveMode');
    const simMode = document.getElementById('simulationMode');
    const simControls = document.getElementById('simulationControls');
    
    function handleModeChange() {
        isSimulationMode = simMode.checked;
        simControls.classList.toggle('d-none', !isSimulationMode);
        
        if (isSimulationMode) {
            if (locationWatchId) {
                navigator.geolocation.clearWatch(locationWatchId);
                locationWatchId = null;
            }
            // Get initial position once
            navigator.geolocation.getCurrentPosition(
                handlePositionUpdate,
                handleLocationError,
                highAccuracyOptions
            );
        } else {
            startLocationTracking();
        }
    }
    
    liveMode.addEventListener('change', handleModeChange);
    simMode.addEventListener('change', handleModeChange);
});
// Share roadSegments with road_crossing.js
var roadSegments = []; // Array to store road segments
// Declare roadLayers only if not already declared
if (typeof roadLayers === 'undefined') {
    var roadLayers = []; // Array to store Leaflet layers for road segments
}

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
            <div style="margin-bottom: 5px;"><img src="/static/images/traffic-light.png" style="height: 20px;"> Traffic Light</div>
            <div style="margin-bottom: 5px;"><i class="bi bi-person-fill text-primary" style="font-size: 16px;"></i> Your Location</div>
            <div><span style="display: inline-block; width: 16px; height: 3px; background-color: blue; vertical-align: middle;"></span> 1km Radius</div>
        `;
        return div;
    };

    legend.addTo(map);
}

// Show loading HUD with message
function showLoading(message) {
    const loadingHud = document.getElementById('loadingHud');
    const loadingMessage = document.getElementById('loadingMessage');

    if (loadingHud && loadingMessage) {
        loadingMessage.textContent = message || 'Loading...';
        loadingHud.classList.remove('d-none');
    }
}

// Hide loading HUD
function hideLoading() {
    const loadingHud = document.getElementById('loadingHud');
    if (loadingHud) {
        loadingHud.classList.add('d-none');
    }
}

// Update step indicator
function updateStepStatus(stepNumber, status) {
    const step = document.getElementById(`step${stepNumber}`);
    if (!step) return;

    const badge = step.querySelector('.badge');
    if (!badge) return;

    // Reset classes
    badge.className = 'badge';

    switch(status) {
        case 'active':
            badge.classList.add('bg-primary');
            badge.textContent = 'Active';
            break;
        case 'complete':
            badge.classList.add('bg-success');
            badge.textContent = 'Complete';
            break;
        case 'pending':
            badge.classList.add('bg-warning');
            badge.textContent = 'Pending';
            break;
        default:
            badge.classList.add('bg-secondary', 'step-inactive');
            badge.textContent = 'Inactive';
    }
}

// Load traffic lights data from server
async function loadTrafficLights() {
    try {
        if (!map) {
            console.error("Map not initialized yet");
            initMap();
        }

        // Update step indicator
        updateStepStatus(2, 'active');

        // Show loading indicator
        showLoading('Fetching traffic lights from server...');

        console.log("Fetching traffic lights from server...");
        const response = await fetch('/get_traffic_lights');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        // Check if the response contains an error message
        if (data.error) {
            throw new Error(data.error);
        }

        // Check if data is an array
        if (!Array.isArray(data)) {
            throw new Error('Invalid response format: expected an array of traffic lights');
        }

        showLoading(`Processing ${data.length} traffic lights...`);
        console.log(`Loaded ${data.length} traffic lights from server`);
        const trafficLights = data;

        // Clear previous markers
        trafficLightMarkers.forEach(marker => marker.remove());
        trafficLightMarkers = [];

        // Add traffic lights to map - initially don't show any
        let validLights = 0;
        let invalidLights = 0;

        // Store all traffic lights in memory but don't add them to map yet
        let allValidTrafficLights = [];

        trafficLights.forEach(light => {
            // Make sure latitude and longitude are valid numbers
            if (typeof light.lat === 'number' && typeof light.lon === 'number' && 
                !isNaN(light.lat) && !isNaN(light.lon)) {

                allValidTrafficLights.push(light);
                validLights++;
            } else {
                invalidLights++;
            }
        });

        // Store the valid lights for later use when user location is available
        window.allTrafficLights = allValidTrafficLights;

        // If we already have user location, show nearby traffic lights
        if (userMarker) {
            showNearbyTrafficLights();
        }

        console.log(`Successfully displayed ${trafficLightMarkers.length} traffic light markers (representing ${validLights} lights)`);
        if (invalidLights > 0) {
            console.warn(`Skipped ${invalidLights} traffic lights with invalid coordinates`);
        }

        // Add legend after loading traffic lights
        addLegend();

        // Update UI with traffic light count
        const statusElement = document.getElementById('locationStatus');
        if (statusElement && statusElement.textContent.includes("Map initialized")) {
            const originalText = statusElement.innerHTML;
            statusElement.innerHTML = originalText.replace(
                "Map initialized with traffic lights.",
                `Map initialized with ${validLights} traffic lights (${trafficLightMarkers.length} markers).`
            );
        }

        // Update step indicator
        updateStepStatus(2, 'complete');

        // Hide loading indicator
        hideLoading();

        // Show success message
        showMessage(`Successfully loaded ${validLights} traffic lights`, 'success');

        return true;
    } catch (error) {
        console.error('Error loading traffic lights:', error);
        showError(`Failed to load traffic lights: ${error.message}`);

        // Update step indicator
        updateStepStatus(2, 'inactive');

        // Hide loading indicator
        hideLoading();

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

    // Update step indicator
    updateStepStatus(1, 'active');

    // Show loading indicator
    showLoading('Acquiring your location...');

    // Update UI to show tracking is starting
    document.getElementById('locationStatus').className = 'alert alert-info';
    document.getElementById('locationStatus').textContent = 'Acquiring location...';
    document.getElementById('detectionResults').classList.remove('d-none');

    // Clear existing watch
    if (locationWatchId) {
        navigator.geolocation.clearWatch(locationWatchId);
    }

    // Try first with high accuracy (might fail on some devices)
    const highAccuracyOptions = {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
    };

    // Fallback options with lower accuracy but higher chance of success
    const fallbackOptions = {
        enableHighAccuracy: false,
        timeout: 30000,
        maximumAge: 60000  // Allow cached position up to 1 minute old
    };

    // First try to get a single position to ensure we can get location
    navigator.geolocation.getCurrentPosition(
        function(position) {
            // Successfully got position, now start continuous tracking
            document.getElementById('locationStatus').className = 'alert alert-success';
            document.getElementById('locationStatus').textContent = 'Location tracking active';

            // Update user marker with initial position
            updateUserMarker(position.coords.latitude, position.coords.longitude);

            // Start continuous tracking
            locationWatchId = navigator.geolocation.watchPosition(
                handlePositionUpdate,
                handleLocationError,
                highAccuracyOptions
            );

            // Update step status
            updateStepStatus(1, 'complete');

            // Hide loading indicator
            hideLoading();

            // Show success message
            showMessage('Location tracking activated successfully', 'success');

            // Highlight the "Load Roads" button as the next step
            updateStepStatus(3, 'pending');
        },
        function(error) {
            console.log("High accuracy position failed, trying fallback", error);
            showLoading('High accuracy failed. Trying with lower accuracy...');

            // Try again with less demanding options
            navigator.geolocation.getCurrentPosition(
                function(position) {
                    document.getElementById('locationStatus').className = 'alert alert-warning';
                    document.getElementById('locationStatus').textContent = 'Location tracking active (low accuracy mode)';

                    // Update user marker with initial position
                    updateUserMarker(position.coords.latitude, position.coords.longitude);

                    // Start continuous tracking with fallback options
                    locationWatchId = navigator.geolocation.watchPosition(
                        handlePositionUpdate,
                        handleLocationError,
                        fallbackOptions
                    );

                    // Update step status
                    updateStepStatus(1, 'complete');

                    // Hide loading indicator
                    hideLoading();

                    // Show success message with warning about accuracy
                    showMessage('Location tracking activated with lower accuracy', 'warning');

                    // Highlight the "Load Roads" button as the next step
                    updateStepStatus(3, 'pending');
                },
                function(error) {
                    // Both high and low accuracy failed
                    updateStepStatus(1, 'inactive');
                    hideLoading();
                    handleLocationError(error);
                },
                fallbackOptions
            );
        },
        highAccuracyOptions
    );
}

// Store the last position for road crossing checks
let lastRoadCheckPosition = null;
const MIN_DISTANCE_FOR_ROAD_CHECK = 5; // meters

// Handle successful position update
async function handlePositionUpdate(position) {
    console.log(`=== POSITION UPDATE ===`);
    const userLat = position.coords.latitude;
    const userLon = position.coords.longitude;
    const currentPosition = { lat: userLat, lng: userLon };

    console.log(`New position: (${userLat.toFixed(6)}, ${userLon.toFixed(6)})`);

    // Update user marker on map
    updateUserMarker(userLat, userLon);

    try {
        // Send position to server to check for jaywalking
        console.log("Sending position to server for jaywalking check...");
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
        console.log("Server jaywalking check response:", data);

        // Update UI based on response
        updateDetectionStatus(data.is_jaywalking, data.email_alert_sent);
        updateNearestTrafficLight(data.nearest_traffic_light_id, data.distance);

        // Check for road crossing if road detection is active
        if (roadDetectionActive) {
            console.log("Road detection is active");

            if (!previousPosition) {
                console.log("No previous position available - storing current position for next check");
            } else {
                // Only check if we've moved a significant distance
                const distanceSinceLastCheck = !lastRoadCheckPosition ? Infinity : calculateDistance(
                    lastRoadCheckPosition.lat, lastRoadCheckPosition.lng,
                    currentPosition.lat, currentPosition.lng
                );

                console.log(`Distance since last road check: ${distanceSinceLastCheck.toFixed(2)}m (threshold: ${MIN_DISTANCE_FOR_ROAD_CHECK}m)`);

                if (!lastRoadCheckPosition || distanceSinceLastCheck >= MIN_DISTANCE_FOR_ROAD_CHECK) {
                    // Update last check position
                    lastRoadCheckPosition = currentPosition;

                    // Check if we need to load road segments
                    if (!roadSegments || roadSegments.length === 0) {
                        console.log("No road segments loaded - loading them now");
                        await fetchRoadSegmentsWithTrafficLights(userLat, userLon);
                    }

                    console.log("Checking for road crossing...");
                    const crossingResult = checkRoadCrossing(previousPosition, currentPosition);

                    if (crossingResult.crossed) {
                        console.log("=== ROAD CROSSING DETECTED ===");
                        console.log("Road name:", crossingResult.roadName);
                        console.log("Used traffic light:", crossingResult.usedTrafficLight);
                        console.log("Current position:", currentPosition);
                        console.log("Previous position:", previousPosition);
                        console.log("Full crossing data:", crossingResult);
                        const statusText = crossingResult.usedTrafficLight ?
                            `Road crossed safely at ${crossingResult.roadName} using traffic light` :
                            `Warning: Jaywalking detected at ${crossingResult.roadName} without using traffic light`;

                        showMessage(statusText, crossingResult.usedTrafficLight ? 'success' : 'warning');
                        updateCrossingStatus(statusText, crossingResult.usedTrafficLight);
                    } else {
                        console.log("No road crossing detected");
                    }
                } else {
                    console.log("Skipping road crossing check - not moved enough distance");
                }
            }
        } else {
            console.log("Road detection is not active - skipping road crossing check");
        }

        // Update previous position for next check
        previousPosition = currentPosition;

    } catch (error) {
        console.error('Error checking jaywalking:', error);
        showError(`Error checking jaywalking: ${error.message}`);
    }

    console.log(`=== END POSITION UPDATE ===`);
}

// Last known user position
let lastUserPosition = null;
const minDistanceToUpdate = 10; // Minimum distance in meters to trigger a refresh

// Update user marker on map
function updateUserMarker(lat, lon) {
    const newPosition = { lat, lon };
    let shouldUpdateTrafficLights = true;

    // Check if we should update the traffic lights based on distance moved
    if (lastUserPosition) {
        const distanceMoved = calculateDistance(
            lastUserPosition.lat, lastUserPosition.lon,
            newPosition.lat, newPosition.lon
        );

        // Only update traffic lights if moved more than minDistanceToUpdate
        shouldUpdateTrafficLights = distanceMoved >= minDistanceToUpdate;

        if (shouldUpdateTrafficLights) {
            console.log(`User moved ${distanceMoved.toFixed(2)}m - updating traffic lights`);
        }
    }

    // Update the last known position
    lastUserPosition = newPosition;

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

    // Show nearby traffic lights based on new position
    if (shouldUpdateTrafficLights) {
        showNearbyTrafficLights();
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
            icon: L.icon({
                iconUrl: './static/images/traffic-light.png',
                iconSize: [35, 55],  // Larger size to highlight it
                iconAnchor: [17, 55],
                popupAnchor: [0, -55],
                className: 'nearest-traffic-light'
            })
        }).addTo(map);

        // Add a custom CSS class to make it pulse
        document.querySelector('.nearest-traffic-light').style.filter = 'drop-shadow(0 0 10px red)';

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
function updateDetectionStatus(isJaywalking, emailSent) {
    const statusElement = document.getElementById('jaywalking-status');

    if (isJaywalking) {
        statusElement.className = 'alert alert-danger';
        let statusText = 'Potential jaywalking detected!';

        if (emailSent) {
            statusText += ' <i class="bi bi-envelope-check"></i> Alert email sent!';
        }

        statusElement.innerHTML = statusText;
    } else {
        statusElement.className = 'alert alert-success';
        statusElement.textContent = 'No jaywalking detected';
    }
}

// Handle location error
function handleLocationError(error) {
    let errorMessage;
    let troubleshootingTips = '';

    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage = "Location permission denied.";
            troubleshootingTips = `
                <ul>
                    <li>Check your browser settings to allow location access for this site</li>
                    <li>Look for the location icon in your browser's address bar and click it to grant permission</li>
                    <li>On Chrome: Click the lock/info icon in the address bar > Site settings > Location > Allow</li>
                    <li>On Firefox: Click the shield icon in the address bar > Site permissions > Location > Allow</li>
                    <li>On Safari: Go to Settings > Privacy > Location Services > Enable for this website</li>
                </ul>
                <div class="alert alert-info">
                    <p><strong>If you've already enabled location but still see this error:</strong></p>
                    <p>Browser permissions might be cached. Try these steps:</p>
                    <ol>
                        <li>Click the button below to reset permissions</li>
                        <li>When prompted again, allow location access</li>
                    </ol>
                    <button class="btn btn-primary btn-sm mt-2" onclick="resetLocationPermission()">Reset Location Permission</button>
                </div>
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
            <p><strong>For testing purposes:</strong> You can set a manual location</p>
            <button class="btn btn-sm btn-secondary" onclick="setManualLocation(1.3521, 103.8198)">Set to Singapore Center</button>
        </div>
    `;

    showError(errorMessage, troubleshootingTips);

    // Update status
    document.getElementById('locationStatus').className = 'alert alert-danger';
    document.getElementById('locationStatus').innerHTML = `
        ${errorMessage}
        <div class="mt-2">
            <button class="btn btn-sm btn-primary" onclick="startLocationTracking()">Try Again</button>
        </div>
    `;
}

// Function to reset location permission
function resetLocationPermission() {
    if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' })
            .then(function(permissionStatus) {
                console.log('Current permission state:', permissionStatus.state);

                // Request a new permission
                showMessage('Requesting location permission again...', 'info');

                // Force a new permission prompt by clearing any internal state
                if (locationWatchId) {
                    navigator.geolocation.clearWatch(locationWatchId);
                    locationWatchId = null;
                }

                // Use a setTimeout to give browser time to reset internal state
                setTimeout(() => {
                    startLocationTracking();
                }, 500);
            })
            .catch(function(error) {
                console.error('Error checking permission:', error);
                // Fallback if permissions API fails
                startLocationTracking();
            });
    } else {
        // Fallback for browsers without permissions API
        showMessage('Your browser does not support permission management. Trying alternative method...', 'warning');
        if (locationWatchId) {
            navigator.geolocation.clearWatch(locationWatchId);
            locationWatchId = null;
        }
        // Force refresh the page to clear any cached permissions
        location.reload();
    }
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
// Make function globally accessible for the onclick handler
function handleAccept() {
    consentGranted = true;

    // Hide the consent dialog without using Bootstrap Modal API
    const consentDialog = document.getElementById('consentDialog');
    if (consentDialog) {
        consentDialog.style.display = 'none';
    }

    // Initialize map
    initMap();

    // First load traffic lights
    loadTrafficLights().then(success => {
        if (success) {
            // Then start location tracking
            startLocationTracking();
        }
    });
};

function handleDecline() {
    // Hide the consent dialog without using Bootstrap Modal API
    const consentDialog = document.getElementById('consentDialog');
    if (consentDialog) {
        consentDialog.style.display = 'none';
    }

    showError("Location tracking requires consent. Application functionality is limited.");

    // Still initialize map but don't track location
    initMap();
    loadTrafficLights();
};

// Preload the traffic light image
function preloadImages() {
    const trafficLightImg = new Image();
    trafficLightImg.src = './static/images/traffic-light.png';
    console.log("Preloading traffic light image");
}

// Save notification settings
function saveSettings() {
    const email = document.getElementById('emailAddress').value;
    const enableAlerts = document.getElementById('enableEmailAlerts').checked;

    fetch('/save_settings', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            email: email,
            enableAlerts: enableAlerts
        }),
    })
    .then(response => {
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
    })
    .then(data => {
        // Show success message
        const alertElement = document.getElementById('settingsSavedAlert');
        alertElement.classList.remove('d-none');

        // Hide after 3 seconds
        setTimeout(() => {
            alertElement.classList.add('d-none');
        }, 3000);

        console.log("Settings saved:", data);
    })
    .catch(error => {
        console.error('Error saving settings:', error);
        showError(`Error saving settings: ${error.message}`);
    });
}

// Load user settings
function loadSettings() {
    fetch('/get_settings')
    .then(response => {
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
    })
    .then(data => {
        // Update form fields
        document.getElementById('emailAddress').value = data.email || '';
        document.getElementById('enableEmailAlerts').checked = data.enableAlerts || false;

        console.log("Settings loaded:", data);
    })
    .catch(error => {
        console.error('Error loading settings:', error);
    });
}

// Initialize when page is loaded
document.addEventListener('DOMContentLoaded', function() {
    // Preload images
    preloadImages();

    // Load user settings
    loadSettings();

    // Add event listener for settings form
    document.getElementById('saveSettingsBtn').addEventListener('click', saveSettings);

    initMap();

    // Show location status message
    document.getElementById('locationStatus').innerHTML = `
        <div class="alert alert-info">
            <p>Map initialized with traffic lights.</p>
            <p>To find the nearest traffic light and detect jaywalking, we need your location.</p>
            <button id="startLocationButton" class="btn btn-primary mt-2">
                <i class="bi bi-geo-alt"></i> Enable Location Tracking
            </button>
        </div>
    `;

    // Load traffic lights immediately
    loadTrafficLights().then(success => {
        console.log("Traffic lights loaded:", success);

        // Add event listener for the start location button - check if it exists first
        const startButton = document.getElementById('startLocationButton');
        if (startButton) {
            startButton.addEventListener('click', function() {
                console.log("Location tracking button clicked");
                consentGranted = true;
                startLocationTracking();
            });
        }

        // Add event listeners for debug buttons - check if they exist first
        const refreshButton = document.getElementById('refreshTrafficLights');
        if (refreshButton) {
            refreshButton.addEventListener('click', function() {
                loadTrafficLights();
            });
        }

        const findNearestButton = document.getElementById('findNearestTrafficLight');
        if (findNearestButton) {
            findNearestButton.addEventListener('click', function() {
                const manualLat = 1.3521;
                const manualLon = 103.8198;
                setManualLocation(manualLat, manualLon);
            });
        }

        // Display traffic lights count for debugging
        console.log(`Displayed ${trafficLightMarkers.length} traffic lights on map`);
    }).catch(error => {
        console.error("Error loading traffic lights:", error);
    });
});

// Function to manually set location (for testing purposes)
function setManualLocation(lat, lon) {
    if (!map) {
        initMap();
    }

    // Ensure traffic lights are loaded
    if (trafficLightMarkers.length === 0) {
        loadTrafficLights().then(() => {
            continueWithManualLocation(lat, lon);
        });
    } else {
        continueWithManualLocation(lat, lon);
    }
}

// Continue with manual location testing after ensuring traffic lights are loaded
function continueWithManualLocation(lat, lon) {
    // Update UI
    document.getElementById('locationStatus').className = 'alert alert-warning';
    document.getElementById('locationStatus').innerHTML = `
        <p>Using manually set location (for testing)</p>
        <div class="mt-2">
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.3521, 103.8198)">Singapore Center</button>
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.3521, 103.8250)">Orchard Road</button>
            <button class="btn btn-sm btn-outline-secondary m-1" onclick="setManualLocation(1.2833, 103.8333)">Sentosa</button>
        </div>
    `;
    document.getElementById('errorDisplay').classList.add('d-none');
    document.getElementById('detectionResults').classList.remove('d-none');

    // Update map marker
    updateUserMarker(lat, lon);

    console.log(`Testing with manual location: ${lat}, ${lon}`);

    // Call the check jaywalking function with manual coordinates
    fetch('/check_jaywalking', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            latitude: lat,
            longitude: lon,
            crossed_road: crossingResult?.crossed || false,
            used_traffic_light: crossingResult?.usedTrafficLight || false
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


// Function to show traffic lights within 1km radius of user
function showNearbyTrafficLights() {
    // Make sure we have user location and traffic lights data
    if (!userMarker || !window.allTrafficLights) {
        return;
    }

    // Get user position
    const userPos = userMarker.getLatLng();

    // Clear any existing traffic light markers
    trafficLightMarkers.forEach(marker => marker.remove());
    trafficLightMarkers = [];

    // Distance threshold in meters (1000m = 1km)
    const radiusThreshold = 1000;

    // Approximate conversion: 1 degree of latitude = ~111,139 meters
    // Calculate a rough lat/lon bound for quick initial filtering
    const approxDegreeDelta = radiusThreshold / 111139;

    let nearbyLightsCount = 0;

    // Loop through all traffic lights
    window.allTrafficLights.forEach(light => {
        // Quick filter by approximate bounds (much faster than precise calculation)
        if (Math.abs(light.lat - userPos.lat) <= approxDegreeDelta && 
            Math.abs(light.lon - userPos.lng) <= approxDegreeDelta) {

            // More precise distance calculation using Haversine formula
            const distance = calculateDistance(
                userPos.lat, userPos.lng, 
                light.lat, light.lon
            );

            // If within threshold, add marker
            if (distance <= radiusThreshold) {
                const marker = L.marker([light.lat, light.lon], {
                    icon: L.icon({
                        iconUrl: './static/images/traffic-light.png',
                        iconSize: [25, 40],
                        iconAnchor: [12, 40],
                        popupAnchor: [0, -40]
                    })
                }).addTo(map);

                marker.lightId = light.id;
                marker.bindPopup(`Traffic Light ID: ${light.id}<br>Distance: ${distance.toFixed(2)}m`);
                trafficLightMarkers.push(marker);
                nearbyLightsCount++;
            }
        }
    });

    console.log(`Showing ${nearbyLightsCount} traffic lights within ${radiusThreshold}m of user`);

    // Add a circle to show the 1km radius
    if (window.radiusCircle) {
        window.radiusCircle.remove();
    }

    window.radiusCircle = L.circle([userPos.lat, userPos.lng], {
        radius: radiusThreshold,
        color: 'blue',
        fillColor: '#3388ff',
        fillOpacity: 0.1,
        weight: 2
    }).addTo(map);    // Update the UI to show the number of traffic lights displayed
    const trafficLightCountEl = document.getElementById('trafficLightCount');
    if (trafficLightCountEl) {
        trafficLightCountEl.textContent = `Displaying ${nearbyLightsCount} traffic lights within ${radiusThreshold/1000}km`;
    }
}

// Calculate distance between two points using Haversine formula
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    return R * c; // Distance in meters
}

// Function to update position and check for road crossings
function updatePosition(position) {
    const { latitude, longitude, accuracy } = position.coords;
    console.log(`Position update: ${latitude}, ${longitude} (accuracy: ${accuracy}m)`);

    if (!map) return;

    // Save previous position for road crossing detection
    if (userMarker) {
        previousPosition = userMarker.getLatLng();
    }

    // Create or update user marker
    if (!userMarker) {
        userMarker = L.marker([latitude, longitude], {
            icon: L.divIcon({
                className: 'user-marker',
                html: '<i class="fas fa-walking fa-2x"></i>',
                iconSize: [20, 20],
                iconAnchor: [10, 10]
            })
        }).addTo(map);
    } else {
        userMarker.setLatLng([latitude, longitude]);
    }

    // Create or update accuracy circle
    if (!userCircle) {
        userCircle = L.circle([latitude, longitude], {
            radius: accuracy,
            color: '#4285F4',
            fillColor: '#4285F4',
            fillOpacity: 0.2,
            weight: 1
        }).addTo(map);
    } else {
        userCircle.setLatLng([latitude, longitude]);
        userCircle.setRadius(accuracy);
    }

    // Center map on user
    map.setView([latitude, longitude], 18);

    // If traffic lights are loaded, check for jaywalking
    if (window.trafficLightsLoaded) {
        checkJaywalking(latitude, longitude);
        showNearbyTrafficLights();

        // Load road segments if they haven't been loaded yet
        if (roadSegments.length === 0 && roadDetectionActive) {
            loadRoadSegments(latitude, longitude, 1000);
        }

        // Check for road crossing
        if (previousPosition && roadDetectionActive) {
            console.log("Road detection active:", roadDetectionActive);
            console.log("Previous position available:", previousPosition);
            const currentPosition = { lat: latitude, lng: longitude };
            console.log("Checking crossing between previous and current position");
            const crossingResult = checkRoadCrossing(previousPosition, currentPosition);
            console.log("Crossing check result:", crossingResult);

            if (crossingResult.crossed) {
                const statusText = crossingResult.usedTrafficLight ?
                    `Road crossed safely at ${crossingResult.roadName} using traffic light` :
                    `Warning: Road crossed at ${crossingResult.roadName} without using traffic light`;

                showMessage(statusText, crossingResult.usedTrafficLight ? 'success' : 'warning');
                updateCrossingStatus(statusText, crossingResult.usedTrafficLight);
            }
        }
    }
}


// Load road segments from OpenStreetMap via the function in road_crossing.js
async function fetchRoadSegments(latitude, longitude, radius) {
    try {
        // Update step indicator
        updateStepStatus(3, 'active');

        // Show loading message
        showLoading(`Loading road segments within ${radius}m of your location...`);

        showMessage('Loading road segments...', 'info');

        // Use the loadRoadSegments function from road_crossing.js
        const segments = await window.loadRoadSegments(latitude, longitude, radius);

        // Update loading message
        showLoading(`Processing ${segments ? segments.length : 0} road segments...`);

        // If the function returns segments directly
        if (segments && segments.length > 0) {
            roadSegments = segments;
            console.log(`Fetched ${segments.length} road segments from OpenStreetMap`);
        }

        // Display the road segments on the map
        if (typeof window.displayRoadSegments === 'function') {
            window.displayRoadSegments();
            showMessage(`Loaded ${roadSegments.length} road segments`, 'success');
        }

        // Update step indicator
        updateStepStatus(3, 'complete');

        // Update next step as pending
        updateStepStatus(4, 'pending');

        // Hide loading indicator
        hideLoading();

        return segments;
    } catch (error) {
        console.error("Error loading road segments:", error);
        showError(`Error loading road segments: ${error.message}`);

        // Update step indicator to show failure
        updateStepStatus(3, 'inactive');

        // Hide loading indicator
        hideLoading();

        return [];
    }
}

//Helper function to add road segments to the map
function addRoadSegmentsToMap(segments) {
    const layers = [];
    segments.forEach(segment => {
        const polyline = L.polyline(segment.coordinates, { color: 'purple', weight: 3 }).addTo(map);
        polyline.roadName = segment.name;
        layers.push(polyline);
    });
    return layers;
}


// // Placeholder for road crossing detection logic - Replace with actual implementation
// function checkRoadCrossing(previousPosition, currentPosition) {
//     // Replace with your actual road crossing detection algorithm
//     // This is a placeholder, it always returns false
//     const crossed = false;
//     let usedTrafficLight = false;
//     let roadName = 'Unknown Road';

//     // Simulate checking for crossing and traffic light usage
//     for (let i = 0; i < roadSegments.length; i++) {
//         const segment = roadSegments[i];
//         if (isPointInPolygon(currentPosition, segment.coordinates)) {
//             crossed = true;
//             roadName = segment.name;
//             // Simulate checking if a traffic light was used
//             usedTrafficLight = Math.random() < 0.5; // 50% chance of using a traffic light
//             break;
//         }
//     }

//     return { crossed, usedTrafficLight, roadName };

// }

// // Helper function to check if a point is inside a polygon
// function isPointInPolygon(point, polygon) {
//   // Ray casting algorithm to check point in polygon
//   let inside = false;
//   for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
//     const xi = polygon[i].lng, yi = polygon[i].lat;
//     const xj = polygon[j].lng, yj = polygon[j].lat;
//     const intersect = ((yi > point.lng) != (yj > point.lng))
//       && (point.lat < (xj - xi) * (point.lng - yi) / (yj - yi) + xi);
//     if (intersect) inside = !inside;
//   }
//   return inside;
// }

// Road crossing detection algorithm
function checkRoadCrossing(previousPosition, currentPosition) {
    if (!previousPosition || !currentPosition || !roadSegments || roadSegments.length === 0) {
        console.log("Missing data for road crossing detection");
        return { crossed: false, usedTrafficLight: false, roadName: null };
    }

    console.log("=== START ROAD CROSSING CHECK ===");
    console.log("Previous position:", previousPosition);
    console.log("Current position:", currentPosition);

    // Variables to track results
    let crossedRoad = false;
    let crossedRoadName = null;
    let crossedRoadSegment = null;
    let minDistToTrafficLight = Infinity;
    let nearestTrafficLight = null;
    let crossingPoint = null;

    // Check each road segment for intersection
    for (const segment of roadSegments) {
        for (let i = 0; i < segment.coordinates.length - 1; i++) {
            const roadSegmentStart = segment.coordinates[i];
            const roadSegmentEnd = segment.coordinates[i + 1];

            console.log(`Checking road segment: ${segment.roadName || 'Unknown Road'}`);
            console.log(`Segment coordinates: ${roadSegmentStart} to ${roadSegmentEnd}`);

            // Check if user path intersects with road segment
            if (doLineSegmentsIntersect(
                previousPosition.lat, previousPosition.lng,
                currentPosition.lat, currentPosition.lng,
                roadSegmentStart[0], roadSegmentStart[1],
                roadSegmentEnd[0], roadSegmentEnd[1]
            )) {
                crossedRoad = true;
                crossedRoadName = segment.roadName || "Unknown Road";
                crossedRoadSegment = [roadSegmentStart, roadSegmentEnd];
                
                // Calculate crossing point
                crossingPoint = findIntersectionPoint(
                    previousPosition.lat, previousPosition.lng,
                    currentPosition.lat, currentPosition.lng,
                    roadSegmentStart[0], roadSegmentStart[1],
                    roadSegmentEnd[0], roadSegmentEnd[1]
                );
                
                console.log(`Road crossing detected at ${crossedRoadName}`);
                console.log(`Crossing point:`, crossingPoint);
                break;
            }
        }
        if (crossedRoad) break;
    }

    // If no road was crossed, return early
    if (!crossedRoad) {
        console.log("No road crossing detected");
        return { crossed: false, usedTrafficLight: false, roadName: null };
    }

    // Check for nearby traffic lights if we crossed a road
    let usedTrafficLight = false;
    if (crossingPoint && window.allTrafficLights && window.allTrafficLights.length > 0) {
        console.log("Checking nearby traffic lights...");
        
        for (const light of window.allTrafficLights) {
            const distToLight = calculateDistance(
                crossingPoint[0], crossingPoint[1],
                light.lat, light.lng
            );

            console.log(`Distance to traffic light ${light.id}: ${distToLight.toFixed(2)}m`);

            if (distToLight < minDistToTrafficLight) {
                minDistToTrafficLight = distToLight;
                nearestTrafficLight = light;
            }
        }

        // Consider traffic light used if within 10 meters
        const TRAFFIC_LIGHT_THRESHOLD = 10; // meters
        usedTrafficLight = minDistToTrafficLight <= TRAFFIC_LIGHT_THRESHOLD;
        
        console.log(`Nearest traffic light: ${minDistToTrafficLight.toFixed(2)}m away`);
        console.log(`Traffic light used: ${usedTrafficLight}`);
    }

    console.log("=== END ROAD CROSSING CHECK ===");

    return {
        crossed: crossedRoad,
        usedTrafficLight: usedTrafficLight,
        roadName: crossedRoadName,
        nearestTrafficLight: nearestTrafficLight,
        distanceToLight: minDistToTrafficLight
    };
    let minDistToTrafficLight = Infinity;
    let nearestTrafficLight = null;

    // Check each road segment for intersection
    for (const segment of roadSegments) {
        if (!segment.coordinates || segment.coordinates.length < 2) continue;

        // Check each segment of the road (roads can have multiple segments)
        for (let i = 0; i < segment.coordinates.length - 1; i++) {
            const roadSegmentStart = segment.coordinates[i];
            const roadSegmentEnd = segment.coordinates[i + 1];

            // Check if user path intersects this road segment
            if (doLineSegmentsIntersect(
                previousPosition.lat, previousPosition.lng,
                currentPosition.lat, currentPosition.lng,
                roadSegmentStart.lat, roadSegmentStart.lng,
                roadSegmentEnd.lat, roadSegmentEnd.lng
            )) {
                crossedRoad = true;
                crossedRoadName = segment.name || segment.roadName || "Unknown Road";
                crossedRoadSegment = [roadSegmentStart, roadSegmentEnd];
                break;
            }
        }

        if (crossedRoad) break;
    }

    // If no road was crossed, return early
    if (!crossedRoad) {
        return { crossed: false, usedTrafficLight: false, roadName: null };
    }

    // Now check if the user used a traffic light to cross
    // We'll check if the crossing point is close to a traffic light
    let usedTrafficLight = false;

    // Only check for traffic lights if we crossed a road
    if (crossedRoad && window.allTrafficLights && window.allTrafficLights.length > 0) {
        // Find the approximate crossing point
        const crossingPoint = findIntersectionPoint(
            previousPosition.lat, previousPosition.lng,
            currentPosition.lat, currentPosition.lng,
            crossedRoadSegment[0].lat, crossedRoadSegment[0].lng,
            crossedRoadSegment[1].lat, crossedRoadSegment[1].lng
        );

        if (crossingPoint) {
            // Check if any traffic light is close to the crossing point
            for (const light of window.allTrafficLights) {
                const distToLight = calculateDistance(
                    crossingPoint.lat, crossingPoint.lng,
                    light.lat, light.lon
                );

                if (distToLight < minDistToTrafficLight) {
                    minDistToTrafficLight = distToLight;
                    nearestTrafficLight = light;
                }
            }

            // If a traffic light is within 30 meters of the crossing point,
            // we'll consider that the user used it
            const TRAFFIC_LIGHT_THRESHOLD = 30; // meters
            usedTrafficLight = minDistToTrafficLight <= TRAFFIC_LIGHT_THRESHOLD;
        }
    }

    console.log(`Road crossing detected: ${crossedRoadName}`);
    console.log(`Distance to nearest traffic light: ${minDistToTrafficLight.toFixed(2)}m`);
    console.log(`Used traffic light: ${usedTrafficLight}`);

    return {
        crossed: crossedRoad,
        usedTrafficLight: usedTrafficLight,
        roadName: crossedRoadName,
        nearestTrafficLight: nearestTrafficLight,
        distanceToLight: minDistToTrafficLight
    };
}

// Helper function to check if two line segments intersect
function doLineSegmentsIntersect(p1x, p1y, p2x, p2y, p3x, p3y, p4x, p4y) {
    // Calculate the direction of the lines
    const d1x = p2x - p1x;
    const d1y = p2y - p1y;
    const d2x = p4x - p3x;
    const d2y = p4y - p3y;

    // Calculate the determinant
    const det = d1x * d2y - d1y * d2x;

    // If det is zero, lines are parallel
    if (Math.abs(det) < 0.0001) return false;

    // Calculate the parameters t and u
    const t = ((p3x - p1x) * d2y - (p3y - p1y) * d2x) / det;
    const u = ((p3x - p1x) * d1y - (p3y - p1y) * d1x) / det;

    // Check if intersection is within both line segments
    return (t >= 0 && t <= 1 && u >= 0 && u <= 1);
}

// Helper function to find the intersection point of two line segments
function findIntersectionPoint(p1x, p1y, p2x, p2y, p3x, p3y, p4x, p4y) {
    // Calculate the direction of the lines
    const d1x = p2x - p1x;
    const d1y = p2y - p1y;
    const d2x = p4x - p3x;
    const d2y = p4y - p3y;

    // Calculate the determinant
    const det = d1x * d2y - d1y * d2x;

    // If det is zero, lines are parallel
    if (Math.abs(det) < 0.0001) return null;

    // Calculate the parameters t and u
    const t = ((p3x - p1x) * d2y - (p3y - p1y) * d2x) / det;

    // Calculate the intersection point
    return {
        lat: p1x + t * d1x,
        lng: p1y + t * d1y
    };
}

// Helper function to calculate distance to a line segment
function distanceToLineSegment(px, py, x1, y1, x2, y2) {
    const A = px - x1;
    const B = py - y1;
    const C = x2 - x1;
    const D = y2 - y1;

    const dot = A * C + B * D;
    const lenSq = C * C + D * D;
    let param = -1;

    if (lenSq !== 0) {
        param = dot / lenSq;
    }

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

    // Convert to meters using the haversine formula
    return calculateDistance(px, py, xx, yy);
}

// Visualization helper function to show the crossing point
function visualizeCrossing(crossingPoint, usedTrafficLight) {
    // Remove any previous crossing markers
    if (window.crossingMarker) {
        window.crossingMarker.remove();
    }

    // Add a new marker at the crossing point
    window.crossingMarker = L.circleMarker([crossingPoint.lat, crossingPoint.lng], {
        radius: 8,
        color: usedTrafficLight ? 'green' : 'red',
        fillColor: usedTrafficLight ? 'green' : 'red',
        fillOpacity: 0.8,
        weight: 2
    }).addTo(map);

    // Add a popup to show details
    window.crossingMarker.bindPopup(
        `<strong>${usedTrafficLight ? 'Safe Crossing' : 'Jaywalking'}</strong><br>` +
        `${usedTrafficLight ? 'Traffic light used' : 'No traffic light used'}`
    ).openPopup();
}



function showMessage(message, type = 'info') {
    // First check for the messageContainer element
    let container = document.getElementById('messageContainer');

    // If it doesn't exist, create it
    if (!container) {
        console.log('Message container not found, creating one');
        container = document.createElement('div');
        container.id = 'messageContainer';
        container.className = 'position-fixed top-0 end-0 p-3';
        container.style.zIndex = '1050';
        container.style.maxWidth = '350px';
        document.body.appendChild(container);
    }

    // Create the alert
    const alert = document.createElement('div');
    alert.className = `alert alert-${type} mt-2 shadow`;
    alert.innerHTML = message;
    alert.style.opacity = '0';
    alert.style.transition = 'opacity 0.3s ease-in-out';

    // Add close button
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-close float-end';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.onclick = () => alert.remove();
    alert.prepend(closeBtn);

    // Add to container
    container.appendChild(alert);

    // Fade in
    setTimeout(() => alert.style.opacity = '1', 10);

    // Remove after 5 seconds
    setTimeout(() => {
        alert.style.opacity = '0';
        setTimeout(() => alert.remove(), 300);
    }, 5000);
}

// Functions for the settings modal
function openSettingsModal() {
    const settingsModal = new bootstrap.Modal(document.getElementById('settingsModal'));
    settingsModal.show();

    // Pre-populate form with current settings
    document.getElementById('emailInput').value = userSettings.email || '';
    document.getElementById('enableAlertsToggle').checked = userSettings.enableAlerts || false;
}

// Toggle road crossing detection
function toggleRoadDetection() {
    console.log(`=== TOGGLING ROAD DETECTION ===`);
    roadDetectionActive = !roadDetectionActive;
    console.log(`Road detection active: ${roadDetectionActive}`);

    const crossingStatus = document.getElementById('crossingStatus');
    const toggleBtn = document.getElementById('toggleRoadDetectionBtn');

    if (roadDetectionActive) {
        // Enable road crossing detection
        console.log("Enabling road crossing detection");

        // Show loading while initializing
        showLoading('Initializing road crossing detection...');

        // Update step indicator
        updateStepStatus(4, 'active');

        if (crossingStatus) {
            crossingStatus.classList.remove('d-none');
            const statusText = document.getElementById('crossingStatusText');
            if (statusText) {
                statusText.textContent = 'Road crossing detection active';
            }
            crossingStatus.classList.remove('bg-danger');
            crossingStatus.classList.add('bg-success');
        } else {
            console.warn("Crossing status element not found in the DOM");
        }

        if (toggleBtn) {
            toggleBtn.classList.replace('btn-outline-secondary', 'btn-secondary');
            toggleBtn.classList.add('btn-active');
        } else {
            console.warn("Toggle button element not found in the DOM");
        }

        // Load road segments if user location is available
        if (userMarker) {
            console.log("User location available, loading road segments for detection");

            // Reset lastRoadCheckPosition to force immediate check
            lastRoadCheckPosition = null;

            // Check if road segments are already loaded
            if (!roadSegments || roadSegments.length === 0) {
                // If no road segments, prompt to load them first
                showMessage('Please load roads first before enabling detection', 'warning');
                updateStepStatus(3, 'pending');
                updateStepStatus(4, 'inactive');
                hideLoading();
                roadDetectionActive = false;

                if (toggleBtn) {
                    toggleBtn.classList.replace('btn-secondary', 'btn-outline-secondary');
                    toggleBtn.classList.remove('btn-active');
                }

                return;
            }

            // If we have a previous position, we can start checking immediately
            if (previousPosition) {
                console.log("Previous position available - can start crossing detection");
                showMessage('Road crossing detection is now active - Jaywalking will be detected', 'success');
            } else {
                console.log("No previous position yet - will start crossing detection on next position update");
                showMessage('Road crossing detection activated - waiting for movement', 'info');
            }

            // Update step indicator to show all steps are complete
            updateStepStatus(4, 'complete');
        } else {
            console.warn("User location not available, can't load road segments");
            showMessage('Enable location tracking first to detect road crossings', 'warning');

            // Reset the toggle since we can't use it yet
            roadDetectionActive = false;
            updateStepStatus(1, 'pending');
            updateStepStatus(4, 'inactive');

            if (toggleBtn) {
                toggleBtn.classList.replace('btn-secondary', 'btn-outline-secondary');
                toggleBtn.classList.remove('btn-active');
            }
        }

        hideLoading();
    } else {
        // Disable road crossing detection
        console.log("Disabling road crossing detection");
        if (crossingStatus) {
            crossingStatus.classList.add('d-none');
        }

        if (toggleBtn) {
            toggleBtn.classList.replace('btn-secondary', 'btn-outline-secondary');
            toggleBtn.classList.remove('btn-active');
        }

        // Clear road segments from map
        if (window.roadLayers) {
            console.log(`Removing ${window.roadLayers.length} road layers from map`);
            window.roadLayers.forEach(layer => layer.remove());
            window.roadLayers = [];
        }

        // Update step indicator
        updateStepStatus(4, 'inactive');

        showMessage('Road crossing detection deactivated', 'info');
    }
    console.log(`=== ROAD DETECTION TOGGLE COMPLETE ===`);
}

// Update crossing status display
function updateCrossingStatus(text, isSafe) {
    const statusEl = document.getElementById('crossingStatus');
    const textEl = document.getElementById('crossingStatusText');

    if (!statusEl || !textEl) return;

    statusEl.classList.remove('d-none', 'bg-success', 'bg-danger', 'bg-warning');
    statusEl.classList.add(isSafe ? 'bg-success' : 'bg-danger');
    textEl.textContent = text;

    // Hide status after 5 seconds
    setTimeout(() => {
        if (roadDetectionActive) {
            statusEl.classList.remove('bg-danger', 'bg-warning');
            statusEl.classList.add('bg-success');
            textEl.textContent = 'Road crossing detection active';
        } else {
            statusEl.classList.add('d-none');
        }
    }, 5000);
}

// Placeholder for jaywalking check - Replace with actual implementation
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
        // Update UI based on jaywalking status
        updateDetectionStatus(data.is_jaywalking, data.email_alert_sent);
    } catch (error) {
        console.error('Error checking jaywalking:', error);
        showError(`Error checking jaywalking: ${error.message}`);
    }
}
// Load roads near the user's current position
function loadRoadsNearUser() {
    if (!userMarker) {
        showMessage('Please enable location tracking first', 'warning');
        updateStepStatus(1, 'pending');
        return;
    }

    // Highlight button while active
    const loadRoadsBtn = document.getElementById('loadRoadsBtn');
    if (loadRoadsBtn) {
        loadRoadsBtn.classList.add('btn-active');
    }

    const position = userMarker.getLatLng();
    showMessage('Loading road segments within 1km...', 'info');

    // Clear existing road segments
    if (window.roadLayers) {
        window.roadLayers.forEach(layer => layer.remove());
        window.roadLayers = [];
    }

    // Make sure we have traffic light data first
    if (!window.allTrafficLights || window.allTrafficLights.length === 0) {
        showLoading('Loading traffic lights first...');
        updateStepStatus(2, 'pending');

        loadTrafficLights().then(() => {
            // Once traffic lights are loaded, proceed with road segments
            fetchRoadSegmentsWithTrafficLights(position.lat, position.lng);
        }).finally(() => {
            // Remove highlight from button when complete
            if (loadRoadsBtn) {
                loadRoadsBtn.classList.remove('btn-active');
            }
        });
    } else {
        // Traffic lights already loaded, proceed with road segments
        fetchRoadSegmentsWithTrafficLights(position.lat, position.lng)
        .finally(() => {
            // Remove highlight from button when complete
            if (loadRoadsBtn) {
                loadRoadsBtn.classList.remove('btn-active');
            }
        });
    }
}

// Fetch road segments with focus on roads with traffic lights
function fetchRoadSegmentsWithTrafficLights(lat, lng) {
    console.log(`=== FETCHING ROAD SEGMENTS WITH TRAFFIC LIGHTS ===`);
    console.log(`Center: (${lat.toFixed(6)}, ${lng.toFixed(6)})`);

    // Use a larger radius to ensure we capture all relevant roads
    const searchRadius = 2000; // 2km
    console.log(`Search radius: ${searchRadius}m`);

    // Check if we have traffic light data
    if (!window.allTrafficLights || window.allTrafficLights.length === 0) {
        console.error("No traffic light data available - cannot find roads with traffic lights");
        showMessage("No traffic light data available - reloading traffic lights", "warning");

        // Try to load traffic lights first
        return loadTrafficLights().then(() => {
            if (window.allTrafficLights && window.allTrafficLights.length > 0) {
                console.log(`Traffic lights loaded: ${window.allTrafficLights.length}`);
                // Now try again to fetch road segments
                return fetchRoadSegmentsWithTrafficLights(lat, lng);
            } else {
                showError("Could not load traffic light data - jaywalking detection will not work");
                return null;
            }
        });
    }

    console.log(`Using ${window.allTrafficLights.length} traffic lights to find relevant roads`);

    // Use our fetchRoadSegments function which properly handles the call to window.loadRoadSegments
    return fetchRoadSegments(lat, lng, searchRadius)
        .then(segments => {
            if (!segments || segments.length === 0) {
                console.warn("No road segments were loaded from API");
                showMessage("No road segments found in this area", "warning");
                return null;
            }

            console.log(`Loaded ${segments.length} road segments from API`);

            // Make sure roadSegments is updated globally
            window.roadSegments = segments;
            roadSegments = segments;

            // Log a sample of road segments for debugging
            if (segments.length > 0) {
                console.log("Sample road segment:", segments[0]);
            }

            // Highlight roads that have traffic lights nearby
            highlightRoadsWithTrafficLights(segments);

            // The segments should already be displayed by fetchRoadSegments,
            // but we can add a fallback just in case
            if (roadLayers.length === 0) {
                console.log("No road layers created, using fallback display");
                // Fallback to displaying roads manually
                displayRoadsManually(segments);
            } else {
                console.log(`Road layers created: ${roadLayers.length}`);
            }

            console.log(`=== ROAD SEGMENTS FETCHING COMPLETE ===`);
            return segments;
        })
        .catch(error => {
            console.error("Error in fetchRoadSegmentsWithTrafficLights:", error);
            showError(`Failed to load road segments: ${error.message}`);
            return null;
        });
}

// Highlight roads that have traffic lights nearby
function highlightRoadsWithTrafficLights(segments) {
    if (!window.allTrafficLights || window.allTrafficLights.length === 0) {
        console.warn("No traffic light data available for highlighting roads");
        return;
    }

    let roadsWithLightsCount = 0;

    // Iterate through road segments
    for (const layer of roadLayers) {
        if (!layer.getLatLngs) continue;

        const coords = layer.getLatLngs();
        if (!coords || coords.length < 2) continue;

        // Check if any traffic light is near this road segment
        let hasNearbyTrafficLight = false;
        for (const light of window.allTrafficLights) {
            // Check distance from traffic light to road segment
            const distanceToSegment = distanceToLineSegment(
                light.lat, light.lon,
                coords[0].lat, coords[0].lng,
                coords[1].lat, coords[1].lng
            );

            if (distanceToSegment <= 30) { // 30 meters threshold
                hasNearbyTrafficLight = true;
                break;
            }
        }

        // Highlight roads with traffic lights
        if (hasNearbyTrafficLight) {
            layer.setStyle({
                color: '#FF5500',
                weight: 5,
                opacity: 1
            });
            roadsWithLightsCount++;
        } else {
            // Make non-traffic-light roads less prominent
            layer.setStyle({
                color: '#aaaaaa',
                weight: 2,
                opacity: 0.5
            });
        }
    }

    console.log(`Highlighted ${roadsWithLightsCount} roads with nearby traffic lights`);
    showMessage(`Found ${roadsWithLightsCount} roads with traffic lights`, 'info');
}

// Fallback function to display road segments if the main function isn't available
function displayRoadsManually(segments) {
    if (!map) {
        console.error("Map not initialized");
        return;
    }

    console.log("Using fallback display function for", segments.length, "segments");

    // Clear existing road layers
    if (window.roadLayers) {
        window.roadLayers.forEach(layer => layer.remove());
        window.roadLayers = [];
    }

    window.roadLayers = [];

    // Add each road segment to the map
    segments.forEach(segment => {
        if (!segment.coordinates || segment.coordinates.length < 2) {
            console.warn("Invalid segment coordinates:", segment);
            return;
        }

        try {
            const polyline = L.polyline(segment.coordinates, { 
                color: 'purple', 
                weight: 3,
                opacity: 0.8
            }).addTo(map);

            // Add road name as popup if available
            if (segment.roadName) {
                polyline.bindPopup(`<strong>${segment.roadName}</strong>`);
            }

            window.roadLayers.push(polyline);
        } catch (e) {
            console.error("Error adding road segment to map:", e, segment);
        }
    });

    console.log(`Displayed ${window.roadLayers.length} road segments on map`);
}