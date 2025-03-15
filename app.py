import os
import logging
import pandas as pd
import geopandas as gpd
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from shapely.geometry import Point, LineString
from flask import Flask, render_template, request, jsonify, session
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime

# Configure logging
logging.basicConfig(level=logging.DEBUG)
logger = logging.getLogger(__name__)

# Initialize SQLAlchemy
db = SQLAlchemy()

# Email configuration
def send_email_alert(recipient_email, lat, lon):
    """Send email alert for jaywalking detection."""
    try:
        # Get email credentials from environment variables
        smtp_server = os.environ.get('SMTP_SERVER', 'smtp.gmail.com')
        smtp_port = int(os.environ.get('SMTP_PORT', 587))
        smtp_username = os.environ.get('SMTP_USERNAME', '')
        smtp_password = os.environ.get('SMTP_PASSWORD', '')

        if not smtp_username or not smtp_password:
            logger.error("SMTP credentials not configured")
            return False

        # Create message
        msg = MIMEMultipart()
        msg['From'] = smtp_username
        msg['To'] = recipient_email
        msg['Subject'] = 'Jaywalking Alert'

        # Create message body with map link
        map_link = f"https://www.google.com/maps?q={lat},{lon}"
        body = f"""
        <html>
        <body>
        <h2>Jaywalking Detection Alert</h2>
        <p>Potential jaywalking has been detected at the following location:</p>
        <p>Latitude: {lat}, Longitude: {lon}</p>
        <p><a href="{map_link}">View on Google Maps</a></p>
        <p>This is an automated message from your Jaywalking Detection System.</p>
        </body>
        </html>
        """

        msg.attach(MIMEText(body, 'html'))

        # Connect to server and send email
        server = smtplib.SMTP(smtp_server, smtp_port)
        server.starttls()
        server.login(smtp_username, smtp_password)
        server.send_message(msg)
        server.quit()

        logger.info(f"Email alert sent to {recipient_email}")
        return True
    except Exception as e:
        logger.error(f"Failed to send email: {str(e)}")
        return False

def load_traffic_lights_to_db():
    """Load traffic light data from CSV into database."""
    from models import TrafficLight

    try:
        # Only load if no traffic lights exist in database
        if TrafficLight.query.first() is None:
            df = pd.read_csv('traffic_light_data/pedestrian_signals.csv')

            for _, row in df.iterrows():
                traffic_light = TrafficLight(
                    id=int(row['id']),  # Convert to native Python int
                    latitude=float(row['lat']),  # Convert to native Python float
                    longitude=float(row['lon'])  # Convert to native Python float
                )
                db.session.add(traffic_light)

            db.session.commit()
            logger.info("Successfully loaded traffic light data into database")
    except Exception as e:
        logger.error(f"Error loading traffic light data into database: {str(e)}")
        db.session.rollback()

def create_app():
    """Create and configure the Flask application."""
    app = Flask(__name__)

    # Configure the SQLAlchemy part of the app instance
    app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get('DATABASE_URL')
    app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
    app.secret_key = os.environ.get("SESSION_SECRET", "dev_key_only")

    # Initialize SQLAlchemy with the application
    db.init_app(app)

    with app.app_context():
        # Import models here to avoid circular imports
        from models import TrafficLight, JaywalkingIncident

        # Create database tables
        db.create_all()

        # Load initial traffic light data
        load_traffic_lights_to_db()

    @app.route('/')
    def index():
        """Render the main page."""
        return render_template('index.html')

    @app.route('/check_jaywalking', methods=['POST'])
    def check_jaywalking():
        """Check if user location indicates potential jaywalking."""
        try:
            data = request.get_json()
            user_lat = float(data.get('latitude'))
            user_lon = float(data.get('longitude'))

            # Create user location point
            user_point = Point(user_lon, user_lat)
            user_gdf = gpd.GeoDataFrame(geometry=[user_point], crs="EPSG:4326")

            # Get all traffic lights from database
            traffic_lights = TrafficLight.query.all()
            traffic_light_data = {
                'id': [t.id for t in traffic_lights],
                'lat': [t.latitude for t in traffic_lights],
                'lon': [t.longitude for t in traffic_lights]
            }

            # Create GeoDataFrame
            traffic_lights_gdf = gpd.GeoDataFrame(
                traffic_light_data,
                geometry=[Point(xy) for xy in zip(traffic_light_data['lon'], traffic_light_data['lat'])],
                crs="EPSG:4326"
            )

            # Calculate distances
            distances = traffic_lights_gdf.geometry.apply(
                lambda x: user_gdf.geometry[0].distance(x) * 111139  # Convert to meters
            )

            # Find nearest traffic light
            min_distance_idx = distances.idxmin()
            min_distance = distances[min_distance_idx]
            nearest_light_id = traffic_lights_gdf.iloc[min_distance_idx]['id']

            # Get road crossing data
            crossed_road = data.get('crossed_road', False)
            used_traffic_light = data.get('used_traffic_light', False)

            # If road crossed without using traffic light when one was nearby (within 50m)
            is_jaywalking = min_distance <= 50 and crossed_road and not used_traffic_light
            logger.info(f"Jaywalking check: distance={min_distance}m, crossed_road={crossed_road}, used_light={used_traffic_light}, is_jaywalking={is_jaywalking}")

            # Record incident if jaywalking detected
            if is_jaywalking:
                incident = JaywalkingIncident(
                    latitude=user_lat,
                    longitude=user_lon,
                    traffic_light_id=int(nearest_light_id),  # Ensure integer type
                    distance=float(min_distance)  # Ensure float type
                )
                db.session.add(incident)
                db.session.commit()

                # Send email alert if enabled
                if session.get('enable_email_alerts') and session.get('user_email'):
                    send_email_alert(
                        session.get('user_email'),
                        user_lat,
                        user_lon
                    )

            return jsonify({
                'is_jaywalking': bool(is_jaywalking),  # Explicitly convert to bool
                'nearest_traffic_light_id': int(nearest_light_id),
                'distance': float(min_distance),
                'email_alert_sent': bool(is_jaywalking and session.get('enable_email_alerts', False))
            })

        except Exception as e:
            logger.error(f"Error processing request: {str(e)}")
            return jsonify({
                'error': 'Invalid input data'
            }), 400

    @app.route('/get_traffic_lights', methods=['GET'])
    def get_traffic_lights():
        """Return all traffic light locations."""
        try:
            # Load all traffic lights from the database
            traffic_lights = TrafficLight.query.all()

            # Ensure all values are native Python types to avoid serialization issues
            result = []
            for light in traffic_lights:
                try:
                    if light.latitude is not None and light.longitude is not None:
                        result.append({
                            'id': int(light.id),
                            'lat': float(light.latitude),
                            'lon': float(light.longitude)
                        })
                except (ValueError, TypeError) as e:
                    logger.warning(f"Skipping traffic light {light.id}: {str(e)}")
                    continue

            logger.info(f"Successfully retrieved {len(result)} traffic lights")
            return jsonify(result)
        except Exception as e:
            logger.error(f"Error fetching traffic lights: {str(e)}")
            return jsonify({'error': f'Failed to fetch traffic lights: {str(e)}'}), 500

    @app.route('/save_settings', methods=['POST'])
    def save_settings():
        """Save user email notification settings."""
        try:
            data = request.get_json()
            email = data.get('email')
            enable_alerts = data.get('enableAlerts', False)

            if not email:
                return jsonify({'error': 'Email address is required'}), 400

            # Import model here to avoid circular imports
            from models import UserSettings

            # Check if settings already exist
            settings = UserSettings.query.filter_by(email=email).first()

            if settings:
                # Update existing settings
                settings.enable_email_alerts = enable_alerts
            else:
                # Create new settings
                settings = UserSettings(
                    email=email,
                    enable_email_alerts=enable_alerts
                )
                db.session.add(settings)

            db.session.commit()

            # Store in session for current user
            session['user_email'] = email
            session['enable_email_alerts'] = enable_alerts

            return jsonify({'success': True, 'message': 'Settings saved successfully'})

        except Exception as e:
            logger.error(f"Error saving settings: {str(e)}")
            return jsonify({'error': f'Failed to save settings: {str(e)}'}), 500

    @app.route('/get_settings', methods=['GET'])
    def get_settings():
        """Get user email notification settings."""
        try:
            # Check if we have settings in session
            email = session.get('user_email')

            if email:
                return jsonify({
                    'email': email, 
                    'enableAlerts': session.get('enable_email_alerts', False)
                })

            # No settings found
            return jsonify({'email': '', 'enableAlerts': False})

        except Exception as e:
            logger.error(f"Error getting settings: {str(e)}")
            return jsonify({'error': f'Failed to get settings: {str(e)}'}), 500

    @app.route('/record_jaywalking', methods=['POST'])
    def record_jaywalking():
        """Record a road crossing incident without using a traffic light."""
        try:
            data = request.get_json()
            user_lat = float(data.get('latitude'))
            user_lon = float(data.get('longitude'))
            road_name = data.get('road_name', 'Unknown Road')
            used_traffic_light = data.get('used_traffic_light', False)  # Get this from frontend

            logger.info(f"Road crossing detected at ({user_lat}, {user_lon}), road: {road_name}, used_traffic_light: {used_traffic_light}")

            # Create user location point
            user_point = Point(user_lon, user_lat)
            user_gdf = gpd.GeoDataFrame(geometry=[user_point], crs="EPSG:4326")

            # Get all traffic lights from database
            traffic_lights = TrafficLight.query.all()
            traffic_light_data = {
                'id': [t.id for t in traffic_lights],
                'lat': [t.latitude for t in traffic_lights],
                'lon': [t.longitude for t in traffic_lights]
            }

            # Create GeoDataFrame
            traffic_lights_gdf = gpd.GeoDataFrame(
                traffic_light_data,
                geometry=[Point(xy) for xy in zip(traffic_light_data['lon'], traffic_light_data['lat'])],
                crs="EPSG:4326"
            )

            # Calculate distances
            distances = traffic_lights_gdf.geometry.apply(
                lambda x: user_gdf.geometry[0].distance(x) * 111139  # Convert to meters
            )

            # Find nearest traffic light
            min_distance_idx = distances.idxmin()
            min_distance = distances[min_distance_idx]
            nearest_light_id = traffic_lights_gdf.iloc[min_distance_idx]['id']

            # Record the incident - trust the frontend's determination
            # Frontend is already doing the check if traffic light was used
            from models import RoadCrossingIncident

            incident = RoadCrossingIncident(
                latitude=user_lat,
                longitude=user_lon,
                road_name=road_name,
                nearest_traffic_light_id=int(nearest_light_id),
                nearest_traffic_light_distance=float(min_distance),
                used_traffic_light=bool(used_traffic_light)  # Store whether traffic light was used
            )
            db.session.add(incident)
            db.session.commit()

            # Only send email alert for actual jaywalking (not using traffic light)
            email_alert_sent = False
            if not used_traffic_light and session.get('enable_email_alerts') and session.get('user_email'):
                email_alert_sent = send_email_alert(
                    session.get('user_email'),
                    user_lat,
                    user_lon
                )

            return jsonify({
                'success': True,
                'is_jaywalking': not used_traffic_light,
                'incident_id': incident.id,
                'road_name': road_name,
                'nearest_traffic_light_id': int(nearest_light_id),
                'distance_to_light': float(min_distance),
                'email_alert_sent': email_alert_sent
            })

        except Exception as e:
            logger.error(f"Error recording road crossing: {str(e)}")
            return jsonify({
                'error': f'Failed to record road crossing: {str(e)}'
            }), 500

    return app

# Create the application instance
app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)