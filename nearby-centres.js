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
<option value="5">Within 5 km</option>
<option value="10" selected>Within 10 km</option>
<option value="20">Within 20 km</option>
<option value="50">Within 50 km</option>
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
  if (!root || !user) return;

  root.innerHTML = '<div class="dm-nearby-state">Loading subscribed centres...</div>';

  const supabase = window.supabase;

  if (!supabase) {
    root.innerHTML = '<div class="dm-nearby-state">Database connection unavailable. Please refresh.</div>';
    return;
  }

  try {
    const today = new Date().toLocaleDateString('en-CA');

    const { data, error } = await supabase
      .from('service_centres')
      .select('*')
      .eq('category', kind)
      .eq('subscription_status', 'active')
      .gte('subscription_end', today);

    if (error) throw error;

    const rows = (data || []).filter(item =>
      item.latitude !== null &&
      item.longitude !== null &&
      Number.isFinite(Number(item.latitude)) &&
      Number.isFinite(Number(item.longitude))
    ).map(item => {
      const lat = Number(item.latitude);
      const lon = Number(item.longitude);

      return {
        id: item.id,
        name: item.name,
        address: item.address,
        phone: item.phone || '',
        hours: '',
        services: item.services || '',
        lat,
        lon,
        distance: this._dmNearbyDistance(
          user.lat, user.lon, lat, lon
        )
      };
    }).sort((a, b) => a.distance - b.distance);

    this._dmNearbyResults = this._dmNearbyResults || {
      physio: [],
      lab: []
    };

    this._dmNearbyResults[kind] = rows;

    this.renderNearbyCentres(kind);

  } catch (error) {
    console.error('DORMEDS Supabase nearby error:', error);
    root.innerHTML =
      '<div class="dm-nearby-state">Unable to load centres. Please try again.</div>';
  }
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
              onclick="A.showNearbyCentreServices('${kind}','${item.id}')">${selected ? '✓ Selected' : 'Select centre'}</button>
          </div>
        </article>`;
      }).join('') +
      '<p class="dm-nearby-attribution">Place data © OpenStreetMap contributors. Confirm the centre’s services, phone number and opening hours before visiting.</p>';
  };

proto.showNearbyCentreServices = function(kind, id) {
  const item = (this._dmNearbyResults?.[kind] || []).find(x => x.id === id);
  if (!item) return;

  const services = String(item.services || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

  if (!services.length) {
    this.toast('This centre has not listed its services yet.', 'error');
    return;
  }

  document.getElementById('dm-nearby-service-modal')?.remove();

   const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) {
    this.toast('Booking modal is unavailable. Please refresh.', 'error');
    return;
  }

  modalRoot.innerHTML = `
    <div class="modal-ov" onclick="document.getElementById('modal-root').innerHTML=''">
      <div class="modal" onclick="event.stopPropagation()" style="max-width:480px">
        <div class="modal-h">
          <h3>🏥 Select Centre Service</h3>
          <button class="modal-x" onclick="document.getElementById('modal-root').innerHTML=''">✕</button>
        </div>

        <div class="modal-b">
          <p style="font-size:var(--text-sm);color:var(--text-secondary);margin-bottom:var(--s-3)">
            ${esc(item.name)}
          </p>

          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:var(--s-3)">
            ${services.map((service, index) => `
              <div class="card"
                style="padding:var(--s-4);cursor:pointer;border:1px solid var(--border)"
                onclick="A.selectNearbyService('${kind}','${item.id}',${index})">
                <div style="font-weight:600;font-size:var(--text-sm)">
                  ${esc(service)}
                </div>
                <div style="font-size:var(--text-xs);color:var(--primary);margin-top:8px">
                  Select service →
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="modal-f">
          <button class="btn btn-g"
            onclick="document.getElementById('modal-root').innerHTML=''">
            Cancel
          </button>
        </div>
      </div>
    </div>
  `;
};
proto.selectNearbyService = function(kind, id, serviceIndex) {
  const item = (this._dmNearbyResults?.[kind] || []).find(x => x.id === id);
  if (!item) return;

  const services = String(item.services || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

  const selectedService = services[serviceIndex];
  if (!selectedService) return;

  this._dmNearbySelected = this._dmNearbySelected || {};
  this._dmNearbySelected[kind] = { ...item, selectedService };

  const label = document.getElementById(`dm-nearby-${kind}-picked`);
  if (label) {
    label.textContent =
      `Selected: ${item.name} · ${selectedService} · ${Number(item.distance || 0).toFixed(1)} km`;
  }

  document.getElementById('dm-nearby-service-modal')?.remove();
  this.renderNearbyCentres(kind);
  this.toast('Centre and service selected successfully!');
};
  proto.cNearbyServiceSelect = function(p) {
  const [kind, centreId] = String(p || '').split('/');
  const item = (this._dmNearbyResults?.[kind] || [])
    .find(x => x.id === decodeURIComponent(centreId || ''));

  if (!item) {
    return `<div class="c-home">
      <h2>Centre not found</h2>
      <p>Please go back and select a nearby centre again.</p>
      <button class="btn btn-p" onclick="history.back()">Go Back</button>
    </div>`;
  }

  const services = String(item.services || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

  return `<div class="c-home">
    <button class="btn btn-g btn-sm" onclick="history.back()" style="margin-bottom:var(--s-4)">← Back to centres</button>

    <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">
      Select Your ${kind === 'physio' ? 'Physiotherapy' : 'Lab'} Service
    </h2>

    <div class="card" style="padding:var(--s-4);margin:var(--s-4) 0">
      <h3>${esc(item.name)}</h3>
      <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-top:6px">
        ${esc(item.address || '')}
      </p>
    </div>

    <h3 style="margin:var(--s-4) 0">Available Services</h3>

    ${services.length ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:var(--s-3)">
        ${services.map((service, index) => `
          <div class="card" style="padding:var(--s-4);cursor:pointer;border:1px solid var(--border)"
            onclick="A.selectNearbyService('${kind}','${item.id}',${index})">
            <div style="font-weight:600">${esc(service)}</div>
            <div style="color:var(--primary);font-size:var(--text-sm);margin-top:10px">
              Select service →
            </div>
          </div>
        `).join('')}
      </div>
    ` : `
      <p style="color:var(--text-secondary)">No services have been listed by this centre yet.</p>
    `}
  </div>`;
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
  centreAddress: selected.address, centreLat: selected.lat, centreLon: selected.lon,
  centreService: selected.selectedService };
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
