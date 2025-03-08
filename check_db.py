
import os
from app import create_app, db
from models import TrafficLight

def check_traffic_lights():
    """Check if traffic lights are loaded in the database."""
    app = create_app()
    
    with app.app_context():
        # Get count of traffic lights
        count = TrafficLight.query.count()
        print(f"Number of traffic lights in database: {count}")
        
        # Print first 5 traffic lights for verification
        lights = TrafficLight.query.limit(5).all()
        print("\nSample traffic lights:")
        for light in lights:
            print(f"ID: {light.id}, Location: ({light.latitude}, {light.longitude})")
            
if __name__ == "__main__":
    check_traffic_lights()
