from flask import Flask, send_from_directory, request
from pathlib import Path
from extract import extract_data
from uuid import uuid4
import hashlib
import json

app = Flask(__name__)

UPLOAD_FOLDER = Path("photos")
LOCATIONS_FILE = Path("web/locations.json")

# Checks for desyncs between locations.json and actual images in photos folder
# Removes entries in locations.json if no matching image exists in photos
def clean_photo_data():
    if not LOCATIONS_FILE.exists():
        return

    with open(LOCATIONS_FILE, "r") as json_file:
        photo_data = json.load(json_file)

    # Keep only entries whose stored image still exists
    valid_photos = [
        photo for photo in photo_data
        if (UPLOAD_FOLDER / photo["stored_filename"]).exists()
    ]

    # Only rewrite the file if something was removed
    if len(valid_photos) != len(photo_data):
        with open(LOCATIONS_FILE, "w") as json_file:
            json.dump(valid_photos, json_file, indent=4)

        print(
            f"Removed {len(photo_data) - len(valid_photos)} "
            f"missing photo entries"
        )

# Helper to get file hashes - used to detect duplicate images
def get_file_hash(file_path):
    sha256 = hashlib.sha256()

    with open(file_path, "rb") as file:
        while chunk := file.read(8192):
            sha256.update(chunk)

    return sha256.hexdigest()


# Duplicate checker
def is_duplicate(new_file_path):
    new_hash = get_file_hash(new_file_path)

    for existing_file in UPLOAD_FOLDER.iterdir():
        if not existing_file.is_file():
            continue

        if existing_file == new_file_path:
            continue

        if get_file_hash(existing_file) == new_hash:
            return True

    return False


# Save photo metadata to locations.json
def save_photo_data(photo):
    if LOCATIONS_FILE.exists():
        with open(LOCATIONS_FILE, "r") as json_file:
            photo_data = json.load(json_file)
    else:
        photo_data = []

    photo_data.append(photo)

    with open(LOCATIONS_FILE, "w") as json_file:
        json.dump(photo_data, json_file, indent=4)


# Serve the main webpage
@app.route("/")
def home():
    return send_from_directory("web", "index.html")


# Serve uploaded photos
@app.route("/photos/<path:filename>")
def uploaded_photo(filename):
    return send_from_directory("photos", filename)


# Handle photo uploads
@app.route("/upload", methods=["POST"])
def upload():
    files = request.files.getlist("photos")

    uploaded_photos = []

    for file in files:
        if file.filename == "":
            continue

        # Keep the original filename for displaying to the user
        original_filename = file.filename

        # Create a unique filename for storing the image
        extension = Path(original_filename).suffix
        stored_filename = f"{uuid4()}{extension}"
        save_path = UPLOAD_FOLDER / stored_filename

        # Save image file
        file.save(save_path)

        # Check if this exact image has already been uploaded
        if is_duplicate(save_path):
            print(f"Duplicate image: {original_filename}")
            save_path.unlink()
            continue

        # Extract GPS and date/time data
        data = extract_data(save_path)

        # Don't store images that can't be mapped
        if data is None:
            save_path.unlink()
            continue

        latitude, longitude, date_time = data

        if date_time is not None:
            date_time = date_time.isoformat()

        # Store all information about this photo together
        photo = {
            "filename": original_filename,
            "stored_filename": stored_filename,
            "latitude": latitude,
            "longitude": longitude,
            "date_time": date_time
        }

        # Return newly uploaded photos to the frontend
        uploaded_photos.append(photo)

        # Permanently save metadata so it survives page reloads
        save_photo_data(photo)

    return {
        "message": "Upload complete",
        "photos": uploaded_photos
    }


# Serve other files from the web folder
@app.route("/<path:filename>")
def web_files(filename):
    return send_from_directory("web", filename)


if __name__ == "__main__":
    clean_photo_data()
    app.run(debug=True)