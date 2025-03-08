from datetime import datetime
from app import db

class TrafficLight(db.Model):
    """Traffic light locations."""
    __tablename__ = 'traffic_lights'
    
    id = db.Column(db.Integer, primary_key=True)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def __repr__(self):
        return f'<TrafficLight {self.id} at ({self.latitude}, {self.longitude})>'

class JaywalkingIncident(db.Model):
    """Records of potential jaywalking incidents."""
    __tablename__ = 'jaywalking_incidents'
    
    id = db.Column(db.Integer, primary_key=True)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    traffic_light_id = db.Column(db.Integer, db.ForeignKey('traffic_lights.id'), nullable=False)
    distance = db.Column(db.Float, nullable=False)  # Distance in meters
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)

    # Relationship to traffic light
    traffic_light = db.relationship('TrafficLight', backref='incidents')

    def __repr__(self):
        return f'<JaywalkingIncident {self.id} at ({self.latitude}, {self.longitude})>'
