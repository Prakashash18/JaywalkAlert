from datetime import datetime
from app import db

class UserSettings(db.Model):
    """User settings for notifications."""
    __tablename__ = 'user_settings'
    
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), nullable=False)
    enable_email_alerts = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    
    def __repr__(self):
        return f'<UserSettings {self.id}, email={self.email}, alerts_enabled={self.enable_email_alerts}>'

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

class RoadCrossingIncident(db.Model):
    """Records of road crossing incidents."""
    __tablename__ = 'road_crossing_incidents'
    
    id = db.Column(db.Integer, primary_key=True)
    latitude = db.Column(db.Float, nullable=False)
    longitude = db.Column(db.Float, nullable=False)
    road_name = db.Column(db.String(255))
    nearest_traffic_light_id = db.Column(db.Integer, db.ForeignKey('traffic_lights.id'), nullable=True)
    nearest_traffic_light_distance = db.Column(db.Float, nullable=True)  # Distance in meters
    used_traffic_light = db.Column(db.Boolean, default=False)  # Whether a traffic light was used
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)

    # Relationship to traffic light
    nearest_traffic_light = db.relationship('TrafficLight', backref='road_crossings')

    def __repr__(self):
        jaywalking_status = "LEGAL" if self.used_traffic_light else "JAYWALKING"
        return f'<RoadCrossingIncident {self.id} at ({self.latitude}, {self.longitude}), Road: {self.road_name}, Status: {jaywalking_status}>'
