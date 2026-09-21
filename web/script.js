
//#region Init

let photoData = [];
let routePoints = [];
let journeys = []; // an array of arrays that represent a journey by storing photos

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

//#endregion

//#region Distance Geometry  

const EARTH_RADIUS = 6371; // km

// Convert latitude/longitude into a unit 3D vector on a spherical Earth
function latLngToXYZ(lat, lng) {
    const latRad = lat * Math.PI / 180;
    const lngRad = lng * Math.PI / 180;

    return [
        Math.cos(latRad) * Math.cos(lngRad),
        Math.cos(latRad) * Math.sin(lngRad),
        Math.sin(latRad)
    ];
}


// Vector helpers
function vecAdd(v1, v2) {
    return [
        v1[0] + v2[0],
        v1[1] + v2[1],
        v1[2] + v2[2]
    ];
}

function vecSub(v1, v2) {
    return [
        v1[0] - v2[0],
        v1[1] - v2[1],
        v1[2] - v2[2]
    ];
}

function vecScale(scalar, v) {
    return [
        v[0] * scalar,
        v[1] * scalar,
        v[2] * scalar
    ];
}

function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0]
    ];
}

function magnitude(v) {
    return Math.sqrt(dot(v, v));
}

function normalize(v) {
    const mag = magnitude(v);

    return vecScale(1 / mag, v);
}


// Angle between two points on the unit sphere
function angleBetween(a, b) {
    const cosine = Math.max(-1, Math.min(1, dot(a, b)));

    return Math.acos(cosine);
}


// Great-circle distance between two points, in km
function sphericalDistance(a, b) {
    return EARTH_RADIUS * angleBetween(a, b);
}


// Calculate Distance

function distanceToSegment(photo, start, end) {

    const P = latLngToXYZ(photo.latitude, photo.longitude);
    const A = latLngToXYZ(start.lat, start.lng);
    const B = latLngToXYZ(end.lat, end.lng);

    // Handle start and end being the same point
    if (angleBetween(A, B) < 1e-12) {
        return sphericalDistance(P, A);
    }

    // Normal vector to the plane containing the great circle AB
    const N = normalize(cross(A, B));

    // Project P onto the great-circle plane
    const projection = vecSub(
        P,
        vecScale(dot(P, N), N)
    );

    // Extremely rare case where P is perpendicular to the
    // entire great-circle plane
    if (magnitude(projection) < 1e-12) {
        return Math.min(
            sphericalDistance(P, A),
            sphericalDistance(P, B)
        );
    }

    // There are two opposite points where P projects onto
    // the great circle.
    let Q = normalize(projection);

    // Choose the one closest to P
    if (dot(P, Q) < 0) {
        Q = vecScale(-1, Q);
    }

    // Check whether Q actually lies on the finite A-B arc
    const AB = angleBetween(A, B);
    const AQ = angleBetween(A, Q);
    const QB = angleBetween(Q, B);

    const tolerance = 1e-10;

    if (Math.abs((AQ + QB) - AB) <= tolerance) {
        return sphericalDistance(P, Q);
    }

    // Closest point on the great circle isn't on our segment,
    // so one of the endpoints must be closest.
    return Math.min(
        sphericalDistance(P, A),
        sphericalDistance(P, B)
    );
}


function distanceToRoute(photo, routePoints) {
    let minDistance = Infinity;

    if (routePoints.length === 1) {
        const point = routePoints[0];

        return sphericalDistance(
            latLngToXYZ(photo.latitude, photo.longitude),
            latLngToXYZ(point.lat, point.lng)
        );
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


function selectPhotosNearRoute(photos, routePoints) {
    const maxDist = routeDistanceInput.valueAsNumber;

    return photos.filter(photo =>
        distanceToRoute(photo, routePoints) <= maxDist
    );
}

//#endregion

//#region Route Functions

function routeClickEvent(event) {
    //tempLayer.clearLayers();
    routePoints.push(event.latlng);
    L.circleMarker(event.latlng, {color: "red", fillColor: "red", fillOpacity: 1, radius: 8}).addTo(tempLayer);
    L.polyline(routePoints, {color: "red"}).addTo(tempLayer);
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
//#endregion

//#region Journey Functions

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
    journeys.push(journeyArr);
    for(const journey of journeyArr){
        const line = L.polyline(
            journey.map(photo =>
                [photo.latitude, photo.longitude]
                )
        );
    
        line.addTo(journeyLayer);
    }

    
}

// Return a journey (represented as an array of photo data) that contains the parameter photo
function findJourney(photo){
    return journeys.find(journey => journey.includes(photo));
}

//#endregion

//#region General Utility Functions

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

//#endregion

//#region Photo Loading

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

//#endregion

//#region Event Listeners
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
    journeyLayer.clearLayers();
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
//#endregion

initializeMap();