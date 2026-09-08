from PIL import Image, ExifTags, UnidentifiedImageError
from pathlib import Path
from datetime import datetime
import json

def dms_to_decimal(dms, ref):
    degrees, minutes, seconds = map(float, dms)

    decimal = degrees + minutes / 60 + seconds / 3600

    if ref in ["S", "W"]:
        decimal *= -1

    return decimal

def extract_data(file):
    try:
        # get image and exif data
        with Image.open(file) as image:
            exif = image.getexif()

    # handle issues 
    except UnidentifiedImageError:
        print(f"Could not identify image: {file}")
        return None

    except OSError as error:
        print(f"Could not read image: {file}")
        print(error)
        return None

    if not exif:
        print(f"No EXIF data: {file}")
        return None
    
    #get gps data
    gps = exif.get_ifd(ExifTags.IFD.GPSInfo)
    
    #handle gps data issues
    if not gps:
        print(f"No GPS data: {file}")
        return None

    required_tags = [1, 2, 3, 4]

    if not all(tag in gps for tag in required_tags):
        print(f"Incomplete GPS data: {file}")
        return None

    #process gps data into latitude and longitude coordinates
    latitude = dms_to_decimal(gps[2], gps[1])
    longitude = dms_to_decimal(gps[4], gps[3])
    
    exif_ifd = exif.get_ifd(ExifTags.IFD.Exif)

    date_time_string = exif_ifd.get(ExifTags.Base.DateTimeOriginal)

    if date_time_string:
        date_time = datetime.strptime(
        date_time_string,
        "%Y:%m:%d %H:%M:%S"
        )
    else:
        print(f"No date/time data: {file}")
        date_time = None

    return latitude, longitude, date_time

    


#----------MAIN CODE-------------
if __name__ == "__main__":
    photo_folder = Path("photos")
    photo_data = []

    for file in photo_folder.iterdir():

        if not file.is_file():
            continue

        data = extract_data(file)

        if data is None:
            continue

        latitude, longitude, date_time = data

        photo_data.append({
            "filename": file.name,
            "latitude": latitude,
            "longitude": longitude,
            "date_time": date_time
        })
    # end loop

    # sort by date-time (images with no date-time data will be at end)
    photo_data.sort(
        key=lambda photo: (
            photo["date_time"] is None,
            photo["date_time"]
        )
    )

    # convert date time into iso format
    for photo in photo_data:
        if photo["date_time"] is not None:
            photo["date_time"] = photo["date_time"].isoformat()

    # create json
    with open("web/locations.json", "w") as json_file:
        json.dump(photo_data, json_file, indent=4)




