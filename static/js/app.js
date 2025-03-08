// Global variables
let watchId = null;
let consentGranted = false;

// Show privacy consent modal on page load
document.addEventListener('DOMContentLoaded', () => {
    const privacyModal = new bootstrap.Modal(document.getElementById('privacyModal'));
    privacyModal.show();
});

// Handle consent buttons
document.getElementById('acceptConsent').addEventListener('click', () => {
    consentGranted = true;
    document.getElementById('privacyModal').classList.remove('show');
    document.querySelector('.modal-backdrop').remove();
    startLocationTracking();
});

document.getElementById('declineConsent').addEventListener('click', () => {
    document.getElementById('locationStatus').innerHTML = 
        'Location tracking disabled. Please accept privacy consent to use this application.';
    document.getElementById('locationStatus').className = 'alert alert-warning';
});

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
            timeout: 5000,
            maximumAge: 0
        };

        try {
            watchId = navigator.geolocation.watchPosition(
                handlePosition,
                handleLocationError,
                options
            );
            
            document.getElementById('detectionResults').classList.remove('d-none');
            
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
    
    switch(error.code) {
        case error.PERMISSION_DENIED:
            errorMessage += "Location permission denied.";
            break;
        case error.POSITION_UNAVAILABLE:
            errorMessage += "Location information unavailable.";
            break;
        case error.TIMEOUT:
            errorMessage += "Location request timed out.";
            break;
        default:
            errorMessage += error.message || "Unknown error occurred.";
    }

    showError(errorMessage);
}

function showError(message) {
    const errorDisplay = document.getElementById('errorDisplay');
    errorDisplay.textContent = message;
    errorDisplay.classList.remove('d-none');
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
    }
});
