// Store every loaded photo in one place so the map can always be rebuilt
let photoData = [];
let routePoints = [];

let inRoute = false;

// Create the map and set its fallback location and zoom level
const map = L.map("map").setView([39.0, 0.0], 3);

// Keep photo markers in their own layer so they can be cleared and redrawn
const markerLayer = L.layerGroup().addTo(map);

// Keep journey markers in their own layer so the cna be cleared and redrawn
const journeyLayer = L.layerGroup().addTo(map);

const tempLayer = L.layerGroup().addTo(map);

const routeFilterButton = document.getElementById("route-filter-button");
const routeDistanceInput = document.getElementById("route-distance");
const routeFilterSubmit = document.getElementById("route-filter-submit");

// max number of days between two photos to be considered a part of the same journey
let daysBetweenPhotos = 14;


// Add OpenStreetMap as the visual map layer
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

function latLngToXY(lat, lng, refLatRads){
    return [111.32 * Math.cos(refLatRads) * lng, 111.32 * lat];
}

// all vector math helpers assumes valid 2d vectors
function vecAdd(v1, v2){
    return [v1[0] + v2[0], v1[1] + v2[1]]; 
}

function vecSub(v1, v2){
    return [v1[0] - v2[0], v1[1] - v2[1]]; 
}

function vecScale(scalar, v) {
    return [v[0] * scalar, v[1] * scalar];
}

function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1];
}

function distanceToSegment(photo, start, end){
    
    const referenceLat = photo.latitude;
    const refLatRads = referenceLat * Math.PI / 180;

    const photoXY = latLngToXY(photo.latitude, photo.longitude, refLatRads);
    const startXY = latLngToXY(start.lat, start.lng, refLatRads);
    const endXY = latLngToXY(end.lat, end.lng, refLatRads);

    const AB = vecSub(endXY, startXY);
    let shortestLine;
    if (dot(AB, AB) === 0){
        // end and start are same place
        shortestLine = vecSub(startXY, photoXY);
    }
    else{
        const AP = vecSub(photoXY, startXY);
        let t = dot(AP, AB) / dot(AB, AB);
        t = Math.max(0, Math.min(1, t));
        shortestLine = vecSub(vecAdd(startXY, vecScale(t, AB)), photoXY);
    }

    return Math.hypot(...shortestLine);
}

function distanceToRoute(photo, routePoints){
    let minDistance = Infinity;

    if (routePoints.length == 1){
        return distanceToSegment(photo, routePoints[0], routePoints[0]);
    }


    for (let i = 0; i < routePoints.length - 1; i++) {
        const distance = distanceToSegment(
            photo,
            routePoints[i],
            routePoints[i + 1]
        );

        minDistance = Math.min(minDistance, distance);
    }

return minDistance;
}

function selectPhotosNearRoute(photos, routePoints){
    const maxDist = routeDistanceInput.valueAsNumber;
    return photos.filter(photo =>
        distanceToRoute(photo, routePoints) <= maxDist
    );
}

// return a subset of photos that match specific filter
// ie: location, time frame, secifically selected photos, etc
async function selectPhoto(filterBy){
    switch (filterBy){
        case "route":
            return selectByRoute();
        default:
            console.error("Invalid filter option");
            break;

    }
}

function routeClickEvent(event) {
    tempLayer.clearLayers();
    routePoints.push(event.latlng);
    L.marker(event.latlng).addTo(tempLayer);
    L.polyline(routePoints).addTo(tempLayer);
}

async function selectByRoute(){
    tempLayer.clearLayers();
    routePoints = [];
    map.on("click", routeClickEvent);

    await waitForRouteEnd();

    map.off("click", routeClickEvent);
    inRoute = false;

    const newPhotoList = selectPhotosNearRoute(photoData, routePoints);

    return newPhotoList;
}

function waitForRouteEnd(){
    return new Promise(resolve => {
        routeFilterSubmit.addEventListener("click", function (event) {
            resolve(event);
        },
        {once: true}
        );
    })
}

// takes in an array of photo data
// returns an array where each element is an array of photos representing a journey
function seperateJourneys(photos){
    return seperateJourneysHelper(0, photos, []);
}

function seperateJourneysHelper(index, array, curJourney){

    if (array == null || array.length <= 0){
        return [];
    }

    const curPhoto = array[index];

    if(curPhoto.date_time == null){
        // this and all following elements have no date-time data
        return [];
    }

    curJourney.push(curPhoto);

    if(index + 1 >= array.length){
        // last element of array
        return [curJourney];
    }

    const nextPhoto = array[index + 1]
    const maxTimeBetween = 1000 * 60 * 60 * 24 * daysBetweenPhotos;
    
    
    if(nextPhoto.date_time == null || new Date(nextPhoto.date_time) - new Date (curPhoto.date_time) > maxTimeBetween){
        // this photo and next are part of different journeys
        return [curJourney, ...seperateJourneysHelper(index + 1, array, [])];
    }
    else{
        // next photo is a part of the current journey
        return seperateJourneysHelper(index + 1, array, curJourney);
    }

}

// Create a journey between the given photos
/*
    A journey is defined by a subset of images in chronological order. 
    Will be represented as markers with lines connecting them
*/
function createJourney(photos){
    const sortedPhotos = sortPhotos(photos);

    const journeyArr = seperateJourneys(sortedPhotos);
    for(const journey of journeyArr){
        const line = L.polyline(
            journey.map(photo =>
                [photo.latitude, photo.longitude]
                )
        );
    
        line.addTo(journeyLayer);
    }

    
}

// Return photos in chronological order, with missing timestamps at the end
function sortPhotos(photos) {
    return [...photos].sort((firstPhoto, secondPhoto) => {
        if (
            firstPhoto.date_time == null &&
            secondPhoto.date_time == null
        ) {
            return 0;
        }

        if (firstPhoto.date_time == null) {
            return 1;
        }

        if (secondPhoto.date_time == null) {
            return -1;
        }

        return firstPhoto.date_time.localeCompare(secondPhoto.date_time);
    });
}


// Add one photo marker to the marker layer
function addPhotoMarker(photo) {
    const marker = L.marker([
        photo.latitude,
        photo.longitude
    ]).addTo(markerLayer);

    marker.bindPopup(`
        <strong>${photo.filename}</strong>
        <br>
        <img
            src="/photos/${encodeURIComponent(photo.stored_filename)}"
            width="250"
        >
        <br>
        ${photo.date_time ?? "No date/time"}
    `);
}


// Rebuild all photo markers and focus map on the markers
function renderPhotoMarkers(photos) {

    markerLayer.clearLayers();

    photos.forEach(photo => {
        addPhotoMarker(photo);
    });

    // Fit map to show all photo markers
    if (photos.length > 0) {
        const bounds = L.latLngBounds(
            photos.map(photo => [
                photo.latitude,
                photo.longitude
            ])
        );

        map.fitBounds(bounds, {
            padding: [40, 40],
            maxZoom: 15
        });
    }
}


// Load photos that were saved during earlier sessions
async function loadSavedPhotos() {
    const response = await fetch("/locations.json");

    if (!response.ok) {
        throw new Error("Could not load saved photo data");
    }

    photoData = await response.json();


    renderPhotoMarkers(photoData);
}


// Upload selected photos and add accepted to photoData
async function uploadPhotos(files) {
    const formData = new FormData();

    for (const file of files) {
        formData.append("photos", file);
    }

    const response = await fetch("/upload", {
        method: "POST",
        body: formData
    });

    if (!response.ok) {
        throw new Error("Photo upload failed");
    }

    const result = await response.json();

    photoData.push(...result.photos);

    renderPhotoMarkers(photoData);
}


const uploadForm = document.getElementById("upload-form");
const photoInput = document.getElementById("photo-input");

uploadForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (photoInput.files.length === 0) {
        return;
    }

    try {
        await uploadPhotos(photoInput.files);
        photoInput.value = "";
    } catch (error) {
        console.error(error);
    }
});

routeFilterButton.addEventListener("click", async function () {
    if (inRoute){
        return;
    }
    inRoute = true;
    // Enable route selection
    const routePhotoData = await(selectPhoto("route"));
    renderPhotoMarkers(routePhotoData);
})

async function initializeMap() {
    try {
        await loadSavedPhotos();

        createJourney(photoData);

        //selectPhoto("route");
    }
    catch(error) {
        console.error(error);
    }
}

initializeMap();