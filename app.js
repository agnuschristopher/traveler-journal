// ============================================================================
// 1. INITIALIZE DATABASE CLIENT STORES (IndexedDB via Dexie)
// ============================================================================
const db = new Dexie("TravelersJournalDB");

db.version(1).stores({
    journals: '++id, lat, lng, title, notes, countryData, image'
});

// ============================================================================
// 2. INITIALIZE MAP SYSTEM & LAYER GROUPS
// ============================================================================
const map = L.map('map').setView([20, 0], 2);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

// Leaflet LayerGroup container to make wiping/re-plotting pins simple for filtering
const markerLayerGroup = L.layerGroup().addTo(map);

// App Memory State Registries
let activeCoords = null;
let temporaryMarker = null;
let uploadedImageBase64 = null;
let currentFetchedCountryInfo = "";

// Initial Boot Lifecycle Routine
renderSavedJournalsFromDB();

// ============================================================================
// 3. REVERSE GEOCODING & REST COUNTRIES API STREAM PIPELINE
// ============================================================================
async function fetchCountryData(lat, lng) {
    const badgeElement = document.getElementById('country-badge');
    badgeElement.innerHTML = "⌛ Exploring records...";

    try {
        const reverseGeocodeUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&cb=${Math.random()}`;
        const geoResponse = await fetch(reverseGeocodeUrl, {
            headers: { 'Accept': 'application/json', 'User-Agent': 'TravelJournalApp/1.0' }
        });
        
        if (!geoResponse.ok) throw new Error("OSM fault");
        const geoData = await geoResponse.json();

        if (!geoData.address || !geoData.address.country_code) {
            currentFetchedCountryInfo = "🌊 International Waters";
            badgeElement.innerHTML = `<strong>${currentFetchedCountryInfo}</strong>`;
            return;
        }

        const countryCode = geoData.address.country_code;
        const restCountriesUrl = `https://restcountries.com/v3.1/alpha/${countryCode}`;
        const countryResponse = await fetch(restCountriesUrl);
        const [countryData] = await countryResponse.json();

        // Standardized name format fallback assignment
        const flag = countryData.flag || "🏳️";
        const countryName = countryData.name.common;
        
        currentFetchedCountryInfo = `${flag} ${countryName}`;
        badgeElement.innerHTML = `<strong>${currentFetchedCountryInfo}</strong>`;
        
    } catch (error) {
        currentFetchedCountryInfo = "🏳️ Unknown Region";
        badgeElement.innerHTML = `${currentFetchedCountryInfo} (Offline Fallback)`;
    }
}

// ============================================================================
// 4. ADVANCED SEARCH OVERLAY ENGINE (Geocoding Lookup)
// ============================================================================
document.getElementById('map-search').addEventListener('keypress', async function(e) {
    if (e.key === 'Enter') {
        const query = e.target.value.trim();
        if (!query) return;

        try {
            const searchUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
            const response = await fetch(searchUrl);
            const data = await response.json();

            if (data.length > 0) {
                const { lat, lon, display_name } = data[0];
                const latitude = parseFloat(lat);
                const longitude = parseFloat(lon);

                // Re-align global state settings onto targeted destination
                activeCoords = { lat: latitude, lng: longitude };
                map.flyTo([latitude, longitude], 12);

                if (temporaryMarker) map.removeLayer(temporaryMarker);
                temporaryMarker = L.marker([latitude, longitude]).addTo(map);

                fetchCountryData(latitude, longitude);
            } else {
                alert("Destination target string could not be verified.");
            }
        } catch (err) {
            console.error("Geocoding failed:", err);
        }
    }
});

// ============================================================================
// 5. INTERACTION ROUTINES & BROWSER WEB HARDWARE APIS
// ============================================================================
map.on('click', function(e) {
    const { lat, lng } = e.latlng;
    activeCoords = { lat, lng };

    if (temporaryMarker) map.removeLayer(temporaryMarker);
    temporaryMarker = L.marker([lat, lng]).addTo(map);

    fetchCountryData(lat, lng);
});

document.getElementById('locate-btn').addEventListener('click', () => {
    if (!navigator.geolocation) return alert("Browser interface lack GPS drivers context entries mapping configurations.");

    navigator.geolocation.getCurrentPosition((pos) => {
        const { latitude, longitude } = pos.coords;
        activeCoords = { lat: latitude, lng: longitude };
        map.flyTo([latitude, longitude], 14);
        
        if (temporaryMarker) map.removeLayer(temporaryMarker);
        temporaryMarker = L.marker([latitude, longitude]).addTo(map);
        
        fetchCountryData(latitude, longitude);
    }, null, { enableHighAccuracy: true });
});

// FileReader File API handler
document.getElementById('journal-image').addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(event) {
        uploadedImageBase64 = event.target.result;
        document.getElementById('image-preview').src = uploadedImageBase64;
        document.getElementById('image-preview-container').style.display = "block";
    };
    reader.readAsDataURL(file);
});

// ============================================================================
// 6. STORAGE MATRIX, DYNAMIC DROPDOWNS & FILTER IMPLEMENTATION
// ============================================================================

function generatePopupHTML(title, notes, country, imageBase64) {
    let html = `<div style="max-width: 200px; font-family: sans-serif;">
                    <span style="font-size:10px; color:#7f8c8d; font-weight:bold; display:block; margin-bottom:2px;">${country}</span>
                    <strong style="font-size:14px; color:#2c3e50;">${title}</strong>
                    <p style="margin: 6px 0 0 0; font-size:12px; color:#555; line-height:1.4;">${notes}</p>`;
    if (imageBase64) {
        html += `<img src="${imageBase64}" style="width:100%; max-height:120px; border-radius:4px; margin-top:8px; object-fit:cover;">`;
    }
    html += `</div>`;
    return html;
}

// Save Entry & Append Country to Dropdown List
document.getElementById('save-entry').addEventListener('click', async () => {
    if (!activeCoords) return alert("Select or search a location boundary target first.");
    
    const title = document.getElementById('journal-title').value.trim();
    const notes = document.getElementById('journal-text').value.trim();

    if (!title || !notes) return alert("Form parameters are incomplete.");

    const finalRecord = {
        lat: activeCoords.lat,
        lng: activeCoords.lng,
        title: title,
        notes: notes,
        countryData: currentFetchedCountryInfo,
        image: uploadedImageBase64
    };

    try {
        await db.journals.add(finalRecord);

        // Instantly add pin to active rendering layer group
        const permanentMarker = L.marker([activeCoords.lat, activeCoords.lng]);
        permanentMarker.bindPopup(generatePopupHTML(title, notes, currentFetchedCountryInfo, uploadedImageBase64));
        markerLayerGroup.addLayer(permanentMarker);

        if (temporaryMarker) map.removeLayer(temporaryMarker);
        
        // Refresh filter index layout map listing
        updateFilterDropdownOptions();

        // Reset variables and UI
        temporaryMarker = null; activeCoords = null; uploadedImageBase64 = null;
        document.getElementById('journal-title').value = "";
        document.getElementById('journal-text').value = "";
        document.getElementById('journal-image').value = "";
        document.getElementById('image-preview-container').style.display = "none";
        document.getElementById('country-badge').textContent = "Saved memory successfully!";
        
    } catch (err) {
        console.error("Storage transactional update error:", err);
    }
});

// Re-generate list items inside the country selection box wrapper
async function updateFilterDropdownOptions() {
    const filterSelect = document.getElementById('country-filter');
    const allRecords = await db.journals.toArray();
    
    // Create a unique set of countries using mapping tracking loops
    const uniqueCountries = [...new Set(allRecords.map(item => item.countryData))];

    // Maintain reset point defaults
    filterSelect.innerHTML = '<option value="all">🌍 Show All Saved Memories</option>';
    
    uniqueCountries.forEach(country => {
        if (!country) return;
        const opt = document.createElement('option');
        opt.value = country;
        opt.textContent = country;
        filterSelect.appendChild(opt);
    });
}

// Master Loop Query Rendering Execution Entry Point
async function renderSavedJournalsFromDB(filterCountry = "all") {
    try {
        // Clear all active pointers inside the map canvas frame boundary
        markerLayerGroup.clearLayers();
        
        let targetEntries = [];
        if (filterCountry === "all") {
            targetEntries = await db.journals.toArray();
        } else {
            // High efficiency conditional indexed structural search query filter pipeline execution
            targetEntries = await db.journals.where('countryData').equals(filterCountry).toArray();
        }

        targetEntries.forEach((entry) => {
            const savedMarker = L.marker([entry.lat, entry.lng]);
            const content = generatePopupHTML(entry.title, entry.notes, entry.countryData, entry.image);
            savedMarker.bindPopup(content);
            markerLayerGroup.addLayer(savedMarker);
        });

        if (filterCountry === "all") updateFilterDropdownOptions();
        
    } catch (err) {
        console.error("Error reading from IndexedDB tables architecture profiles:", err);
    }
}

// Watch selection box option events to filter displayed pins
document.getElementById('country-filter').addEventListener('change', function(e) {
    renderSavedJournalsFromDB(e.target.value);
});

// Clear Data utility logic route hook connection
document.getElementById('clear-db').addEventListener('click', async () => {
    if (confirm("🚨 Wipe out everything inside local IndexedDB?")) {
        await db.journals.clear();
        location.reload();
    }
});