import os
import pandas as pd
from sqlalchemy import create_engine
from app import db, app
from models import TrafficLight

def load_traffic_lights():
    """Load traffic light data from CSV into database."""
    try:
        # First check if the CSV file exists and has data
        csv_path = 'traffic_light_data/pedestrian_signals.csv'
        if not os.path.exists(csv_path):
            print(f"Error: CSV file not found at {csv_path}")
            return

        print("Loading traffic lights data...")
        # Read CSV file from the correct path
        df = pd.read_csv(csv_path)
        total_records = len(df)
        print(f"Found {total_records} records in CSV file")

        # Insert data in batches
        batch_size = 1000
        records_loaded = 0

        with app.app_context():
            # Clear existing records
            print("Clearing existing records...")
            TrafficLight.query.delete()
            db.session.commit()

            for i in range(0, len(df), batch_size):
                batch = df.iloc[i:i + batch_size]
                for _, row in batch.iterrows():
                    try:
                        traffic_light = TrafficLight(
                            id=int(row['id']),  # Convert to native Python int
                            latitude=float(row['lat']),  # Convert to native Python float
                            longitude=float(row['lon'])  # Convert to native Python float
                        )
                        db.session.add(traffic_light)
                        records_loaded += 1
                    except Exception as e:
                        print(f"Error processing record {row['id']}: {str(e)}")
                        continue

                db.session.commit()
                print(f"Processed {records_loaded} out of {total_records} records")

            final_count = TrafficLight.query.count()
            print(f"Final count in database: {final_count}")
            if final_count == total_records:
                print("Traffic lights data loaded successfully")
            else:
                print(f"Warning: Only {final_count} out of {total_records} records were loaded")

    except Exception as e:
        print(f"Error loading traffic lights: {str(e)}")
        with app.app_context():
            db.session.rollback()

if __name__ == "__main__":
    load_traffic_lights()