/* DORMEDS GPS Nearby Centres
 * Adds live nearby physiotherapy and diagnostic laboratory discovery.
 * Requires: existing DORMEDS app (DormedsApp prototype) and HTTPS hosting.
 * Data: OpenStreetMap via Overpass API. Distances are straight-line estimates.
 */
(() => {
  'use strict';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);

  const css = `
    .dm-nearby{border:1px solid var(--border);border-radius:var(--r-xl);padding:var(--s-4);margin:var(--s-4) 0;background:var(--bg-card)}
    .dm-nearby h3{font-size:var(--text-base);margin:0 0 4px}
    .dm-nearby p{font-size:var(--text-xs);color:var(--text-muted);margin:4px 0 10px}
    .dm-nearby-tools{display:flex;gap:var(--s-2);align-items:center;flex-wrap:wrap;margin:var(--s-3) 0}
    .dm-nearby-radius{max-width:160px;min-width:130px}
    .dm-nearby-state{font-size:var(--text-sm);color:var(--text-secondary);padding:var(--s-2) 0}
    .dm-nearby-card{border:1px solid var(--border);border-radius:var(--r-lg);padding:var(--s-3);margin:var(--s-3) 0;background:var(--bg-surface)}
    .dm-nearby-top{display:flex;justify-content:space-between;gap:var(--s-2)}
    .dm-nearby-name{font-size:var(--text-sm);font-weight:700}
    .dm-nearby-distance{font-size:var(--text-xs);color:var(--success);margin-top:4px}
    .dm-nearby-address,.dm-nearby-extra{font-size:var(--text-xs);color:var(--text-secondary);margin-top:7px;overflow-wrap:anywhere}
    .dm-nearby-actions{display:flex;gap:var(--s-2);flex-wrap:wrap;margin-top:var(--s-3)}
    .dm-nearby-attribution{font-size:10px!important;color:var(--text-muted)!important;margin-top:var(--s-3)!important}
    .dm-nearby-picked{font-size:var(--text-xs);color:var(--success);margin-top:var(--s-2)}
    @media(max-width:520px){.dm-nearby-tools{align-items:stretch}.dm-nearby-radius{max-width:none;flex:1}.dm-nearby-actions .btn{flex:1}}
  `;
  if (!document.getElementById('dormeds-nearby-css')) {
    const style = document.createElement('style');
    style.id = 'dormeds-nearby-css';
    style.textContent = css;
    document.head.appendChild(style);
  }
const AppClass = typeof DormedsApp !== 'undefined' ? DormedsApp : window.DormedsApp;
const proto = AppClass?.prototype;
  if (!proto || proto.__nearbyCentresInstalled) {
    console.warn('DORMEDS nearby module: DormedsApp prototype unavailable or already patched.');
    return;
  }
  proto.__nearbyCentresInstalled = true;

  const ENDPOINTS = [
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter'
  ];

  proto._dmNearbyPanel = function(kind) {
    const label = kind === 'physio' ? 'Physiotherapy centres' : 'Diagnostic laboratories';
    return `
      <section class="dm-nearby" aria-label="${label} near you">
        <h3>📍 ${label} near you</h3>
        <p>Use your current location to find up to 5 mapped centres nearby.</p>
        <div class="dm-nearby-tools">
          <select class="inp dm-nearby-radius" id="dm-nearby-${kind}-radius"
                  aria-label="Search radius" onchange="A.renderNearbyCentres('${kind}')">
            <option value="2">Within 2 km</option>
            <option value="2.5">Within 2.5 km</option>
            <option value="5" selected>Within 5 km</option>
            <option value="10">Within 10 km</option>
          </select>
          <button type="button" class="btn btn-p btn-sm"
                  onclick="A.findNearbyCentres('${kind}')">📍 Use my location</button>
        </div>
        <div id="dm-nearby-${kind}-results" aria-live="polite">
          <div class="dm-nearby-state">Tap “Use my location”. Your browser will ask permission to access your location.</div>
        </div>
        <div id="dm-nearby-${kind}-picked" class="dm-nearby-picked">No centre selected.</div>
      </section>`;
  };

  proto._dmNearbyDistance = function(lat1, lon1, lat2, lon2) {
    const rad = x => x * Math.PI / 180;
    const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  proto.findNearbyCentres = async function(kind) {
    const root = document.getElementById(`dm-nearby-${kind}-results`);
    if (!root) return;
    if (!navigator.geolocation) {
      root.innerHTML = '<div class="dm-nearby-state">This browser does not support location access. Try Google Maps search instead.</div>';
      return;
    }
    root.innerHTML = '<div class="dm-nearby-state">📍 Requesting your location…</div>';
    navigator.geolocation.getCurrentPosition(async position => {
      const user = { lat: position.coords.latitude, lon: position.coords.longitude };
      this._dmNearbyLocation = user;
      await this._dmFetchNearby(kind, user);
    }, error => {
      const message = error.code === 1
        ? 'Location permission was denied. Allow location access in your browser settings and try again.'
        : error.code === 2
          ? 'Your location is unavailable. Check your device location/GPS and try again.'
          : 'Location request timed out. Please try again.';
      root.innerHTML = `<div class="dm-nearby-state">${esc(message)}</div>
        <button class="btn btn-g btn-sm" onclick="A.findNearbyCentres('${kind}')">Try again</button>`;
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
  };

  proto._dmFetchNearby = async function(kind, user) {
    const root = document.getElementById(`dm-nearby-${kind}-results`);
   
    // Photon fallback when all Overpass servers fail
    if (!data) {
      try {
        const terms = kind === 'physio'
          ? 'physiotherapist'
          : 'diagnostic laboratory';

        const url = new URL('https://photon.komoot.io/api/');
        url.searchParams.set('q', terms);
        url.searchParams.set('lat', String(user.lat));
        url.searchParams.set('lon', String(user.lon));
        url.searchParams.set('limit', '50');
        url.searchParams.set('lang', 'en');

        const response = await fetch(url.toString());

        if (!response.ok) throw new Error('Photon HTTP ' + response.status);

        const photon = await response.json();

        data = {
          elements: (photon.features || []).map((feature, index) => {
            const p = feature.properties || {};
            const coords = feature.geometry?.coordinates || [];

            return {
              type: 'node',
              id: p.osm_id || ('photon-' + index),
              lat: Number(coords[1]),
              lon: Number(coords[0]),
              tags: {
                name: p.name || 'Centre name unavailable',
                'addr:street': p.street || '',
                'addr:housenumber': p.housenumber || '',
                'addr:suburb': p.district || '',
                'addr:city': p.city || '',
                'addr:full': [
                  p.street,
                  p.housenumber,
                  p.city
                ].filter(Boolean).join(', '),
                phone: p.phone || ''
              }
            };
          }).filter(x =>
            Number.isFinite(x.lat) &&
            Number.isFinite(x.lon)
          )
        };

      } catch (error) {
        console.error('Photon search failed:', error);
      }
    }

    if (!data) {
      root.innerHTML = `
        <div class="dm-nearby-state">
          Search servers are unavailable. Please try again.
        </div>
        <a class="btn btn-g btn-sm"
          target="_blank"
          rel="noopener"
          href="https://www.google.com/maps/search/${
            kind === 'physio'
              ? 'physiotherapy+centres'
              : 'diagnostic+laboratories'
          }/@${user.lat},${user.lon},13z">
          Search Google Maps ↗
        </a>
        <button class="btn btn-g btn-sm"
          onclick="A._dmFetchNearby('${kind}',A._dmNearbyLocation)">
          Retry
        </button>`;
      return;
    }
    const filters = kind === 'physio'
      ? `nwr(around:10000,${user.lat},${user.lon})["healthcare"~"^(physiotherapist|physiotherapy)$"];
         nwr(around:10000,${user.lat},${user.lon})["office"="physiotherapist"];
         nwr(around:10000,${user.lat},${user.lon})["healthcare:speciality"~"physiotherapy",i];`
      : `nwr(around:10000,${user.lat},${user.lon})["healthcare"~"^(laboratory|diagnostic_lab|medical_lab|lab)$"];
         nwr(around:10000,${user.lat},${user.lon})["laboratory"="yes"];
         nwr(around:10000,${user.lat},${user.lon})["amenity"="laboratory"];
         nwr(around:10000,${user.lat},${user.lon})["healthcare:speciality"~"laboratory",i];`;
    const query = `[out:json][timeout:25];(${filters});out center tags;`;
    let data = null;
    for (const endpoint of ENDPOINTS) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: 'data=' + encodeURIComponent(query)
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = await response.json();
        break;
      } catch (err) {
        console.warn('DORMEDS Overpass endpoint failed:', endpoint, err);
      }
    }
    // Photon fallback if all Overpass servers fail
if (!data) {
  try {
    const url = `https://photon.komoot.io/api/?q=physiotherapy&lat=${A._dmNearbyLocation.lat}&lon=${A._dmNearbyLocation.lon}&limit=30`;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Photon request failed');

    const result = await response.json();

    data = {
      elements: (result.features || []).map((feature, index) => ({
        id: index,
        lat: feature.geometry.coordinates[1],
        lon: feature.geometry.coordinates[0],
        tags: {
          name: feature.properties.name || 'Physiotherapy Centre',
          'addr:city': feature.properties.city || ''
        }
      }))
    };
  } catch (err) {
    console.warn('DORMEDS Photon fallback failed:', err);
  }
}
    if (!data) {
      root.innerHTML = `<div class="dm-nearby-state">Nearby search is temporarily unavailable. Please retry shortly.</div>
        <button class="btn btn-g btn-sm" onclick="A._dmFetchNearby('${kind}',A._dmNearbyLocation)">Retry</button>`;
      return;
    }

    const rows = (data.elements || []).map(el => {
      const tags = el.tags || {};
      const point = el.type === 'node' ? el : el.center;
      if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return null;
      const address = [
        [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
        tags['addr:suburb'] || tags['addr:neighbourhood'],
        tags['addr:city'] || tags['addr:town']
      ].filter(Boolean).join(', ');
      return {
        id: `${el.type}-${el.id}`,
        name: tags.name || tags.operator || (kind === 'physio' ? 'Physiotherapy provider (name not listed)' : 'Diagnostic laboratory (name not listed)'),
        address: address || tags['addr:full'] || 'Address not listed on OpenStreetMap',
        phone: tags.phone || tags['contact:phone'] || '',
        hours: tags.opening_hours || '',
        lat: point.lat, lon: point.lon,
        distance: this._dmNearbyDistance(user.lat, user.lon, point.lat, point.lon)
      };
    }).filter(Boolean);

    const seen = new Set();
    this._dmNearbyResults = this._dmNearbyResults || { physio: [], lab: [] };
    this._dmNearbyResults[kind] = rows
      .sort((a, b) => a.distance - b.distance)
      .filter(item => {
        const key = `${item.name.toLowerCase()}|${item.lat.toFixed(5)}|${item.lon.toFixed(5)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    this.renderNearbyCentres(kind);
  };

  proto.renderNearbyCentres = function(kind) {
    const root = document.getElementById(`dm-nearby-${kind}-results`);
    if (!root) return;
    const user = this._dmNearbyLocation;
    if (!user) {
      root.innerHTML = '<div class="dm-nearby-state">Tap “Use my location” to search.</div>';
      return;
    }
    const radius = Number(document.getElementById(`dm-nearby-${kind}-radius`)?.value || 5);
    const items = (this._dmNearbyResults?.[kind] || []).filter(x => x.distance <= radius).slice(0, 5);
    if (!items.length) {
      const term = kind === 'physio' ? 'physiotherapy+clinic' : 'diagnostic+laboratory';
      root.innerHTML = `<div class="dm-nearby-state">No mapped ${kind === 'physio' ? 'physiotherapy centres' : 'laboratories'} found within ${radius} km. Try a wider radius or search Maps.</div>
        <a class="btn btn-g btn-sm" target="_blank" rel="noopener"
           href="https://www.google.com/maps/search/${term}/@${user.lat},${user.lon},13z">Search Google Maps ↗</a>
        <p class="dm-nearby-attribution">Map coverage may be incomplete; this does not mean no centre exists nearby.</p>`;
      return;
    }
    root.innerHTML = `<div class="dm-nearby-state">Showing up to 5 closest mapped results within ${radius} km. Distances are approximate straight-line distances.</div>` +
      items.map(item => {
        const selected = this._dmNearbySelected?.[kind]?.id === item.id;
        const directions = `https://www.google.com/maps/dir/?api=1&destination=${item.lat}%2C${item.lon}`;
        return `<article class="dm-nearby-card">
          <div class="dm-nearby-top"><div>
            <div class="dm-nearby-name">${esc(item.name)}</div>
            <div class="dm-nearby-distance">📍 ${item.distance.toFixed(1)} km away</div>
          </div></div>
          <div class="dm-nearby-address">${esc(item.address)}</div>
          ${item.hours ? `<div class="dm-nearby-extra">🕒 ${esc(item.hours)}</div>` : ''}
          <div class="dm-nearby-actions">
            ${item.phone ? `<a class="btn btn-g btn-sm" href="tel:${encodeURIComponent(item.phone)}">Call</a>` : ''}
            <a class="btn btn-g btn-sm" target="_blank" rel="noopener" href="${directions}">Directions ↗</a>
            <button type="button" class="btn ${selected ? 'btn-s' : 'btn-p'} btn-sm"
              onclick="A.selectNearbyCentre('${kind}','${item.id}')">${selected ? '✓ Selected' : 'Select centre'}</button>
          </div>
        </article>`;
      }).join('') +
      '<p class="dm-nearby-attribution">Place data © OpenStreetMap contributors. Confirm the centre’s services, phone number and opening hours before visiting.</p>';
  };

  proto.selectNearbyCentre = function(kind, id) {
    const item = (this._dmNearbyResults?.[kind] || []).find(x => x.id === id);
    if (!item) return;
    this._dmNearbySelected = this._dmNearbySelected || {};
    this._dmNearbySelected[kind] = item;
    const label = document.getElementById(`dm-nearby-${kind}-picked`);
    if (label) label.textContent = `Selected: ${item.name} · ${item.distance.toFixed(1)} km`;
    this.renderNearbyCentres(kind);
  };

  // Add the GPS panel to the existing screens without replacing their original UI.
  const oldBpt = proto.cBptBook;
  if (typeof oldBpt === 'function') {
    proto.cBptBook = function(...args) {
      let html = oldBpt.apply(this, args);
      const marker = '<h4 style="margin-bottom:var(--s-4)">📋 Session Details</h4>';
      if (html.includes(marker)) html = html.replace(marker, this._dmNearbyPanel('physio') + marker);
      else html = html.replace('</div>`;', this._dmNearbyPanel('physio') + '</div>`;');
      return html;
    };
  }

  const oldLab = proto.cLabBook;
  if (typeof oldLab === 'function') {
    proto.cLabBook = function(...args) {
      let html = oldLab.apply(this, args);
      const marker = 'Results in 12–48 hrs</p>';
      if (html.includes(marker)) html = html.replace(marker, marker + this._dmNearbyPanel('lab'));
      return html;
    };
  }

  // Attach selected centre details to the existing booking records.
  const oldBptConfirm = proto.confirmBptBooking;
  if (typeof oldBptConfirm === 'function') {
    proto.confirmBptBooking = function(...args) {
      const selected = this._dmNearbySelected?.physio;
      const visitType = document.getElementById('bpt_visit_type')?.value || 'home';
      if (visitType === 'clinic' && !selected) {
        this.toast('Please find and select a nearby clinic first.', 'error');
        return;
      }
      const db = this.db, add = db.add;
      db.add = function(collection, record, ...rest) {
        if (collection === 'bpt_bookings' && selected && visitType === 'clinic') {
          record = { ...record, centreId: selected.id, centreName: selected.name,
            centreAddress: selected.address, centreLat: selected.lat, centreLon: selected.lon };
        }
        return add.call(this, collection, record, ...rest);
      };
      try { return oldBptConfirm.apply(this, args); }
      finally { db.add = add; }
    };
  }

  const oldLabConfirm = proto.confirmLabBooking;
  if (typeof oldLabConfirm === 'function') {
    proto.confirmLabBooking = function(...args) {
      const homeCollection = document.getElementById('homeCol')?.checked;
      const selected = this._dmNearbySelected?.lab;
      if (!homeCollection && !selected) {
        this.toast('Select a nearby laboratory or choose home sample collection.', 'error');
        return;
      }
      const db = this.db, add = db.add;
      db.add = function(collection, record, ...rest) {
        if (collection === 'lab_bookings' && !homeCollection && selected) {
          record = { ...record, centreId: selected.id, centreName: selected.name,
            centreAddress: selected.address, centreLat: selected.lat, centreLon: selected.lon };
        }
        return add.call(this, collection, record, ...rest);
      };
      try { return oldLabConfirm.apply(this, args); }
      finally { db.add = add; }
    };
  }

  console.info('DORMEDS GPS nearby centres module loaded.');
})();
