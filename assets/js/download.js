(function () {
  'use strict';

  var root = document.getElementById('download-builds');
  var dataEl = document.getElementById('rapira-releases-data');
  var labelsEl = document.getElementById('rapira-download-labels');
  if (!root || !dataEl || !labelsEl) return;

  var releases = { builds: [], nightly: [] };
  var labels = {};
  try {
    releases = JSON.parse(dataEl.textContent || '{}');
  } catch (err) {
    releases = { builds: [], nightly: [] };
  }
  try {
    labels = JSON.parse(labelsEl.textContent || '{}');
  } catch (err) {
    labels = {};
  }

  var builds = Array.isArray(releases.builds) ? releases.builds : [];
  var nightlies = Array.isArray(releases.nightly) ? releases.nightly : [];
  var RELEASES_URL = 'https://github.com/rapira-rs/rapira/releases';
  var NIGHTLY_URL = 'https://github.com/rapira-rs/rapira/releases/tag/nightly';
  var WIN_NIGHTLY_URL = 'https://github.com/rapira-rs/rapira-windows/releases/tag/nightly';

  var OS_ORDER = ['linux', 'macos', 'windows'];
  var ARCH_ORDER = ['x86_64', 'aarch64'];
  var FORMAT_ORDER = ['tar.gz', 'static.tar.gz', 'zip', 'deb', 'rpm'];
  var OS_LABELS = { linux: 'Linux', macos: 'macOS', windows: 'Windows' };
  var ARCH_LABELS = { x86_64: 'x86_64', aarch64: 'ARM64' };
  var FORMAT_LABELS = {
    'tar.gz': 'tar.gz',
    'static.tar.gz': 'static.tar.gz',
    zip: 'zip',
    deb: 'deb',
    rpm: 'rpm',
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function playToggleSfx() {
    if (window.rapiraSfx && typeof window.rapiraSfx.play === 'function') {
      window.rapiraSfx.play('toggle');
    }
  }

  if (!builds.length) {
    var p = el('p', 'db-status');
    p.append(document.createTextNode((labels.error || 'This build does not contain release metadata.') + ' '));
    var link = el('a', '', labels.releases || 'Open GitHub Releases');
    link.href = RELEASES_URL;
    link.target = '_blank';
    link.rel = 'noopener';
    p.appendChild(link);
    root.replaceChildren(p);
    return;
  }

  function uniqueSorted(items, key, order) {
    var set = {};
    for (var i = 0; i < items.length; i += 1) {
      if (items[i][key]) set[items[i][key]] = true;
    }
    var vals = Object.keys(set);
    if (order) {
      vals.sort(function (a, b) {
        var ia = order.indexOf(a);
        var ib = order.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    } else {
      vals.sort(function (a, b) {
        return String(b).localeCompare(String(a), undefined, { numeric: true });
      });
    }
    return vals;
  }

  function detectOs() {
    var ua = (navigator.userAgent || '').toLowerCase();
    if (ua.indexOf('windows') >= 0) return 'windows';
    if (ua.indexOf('mac') >= 0 || ua.indexOf('darwin') >= 0) return 'macos';
    return 'linux';
  }

  function filterBy(items, crit) {
    return items.filter(function (b) {
      if (crit.os && b.os !== crit.os) return false;
      if (crit.arch && b.arch !== crit.arch) return false;
      if (crit.php && b.php !== crit.php) return false;
      if (crit.format && b.format !== crit.format) return false;
      return true;
    });
  }

  function pick(vals, current) {
    return vals.indexOf(current) >= 0 ? current : vals[0];
  }

  function formatMb(bytes) {
    var n = Number(bytes) || 0;
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  var state = {
    os: detectOs(),
    arch: 'x86_64',
    php: '',
    format: '',
  };

  function normalize() {
    var oses = uniqueSorted(builds, 'os', OS_ORDER);
    state.os = pick(oses, state.os);
    var arches = uniqueSorted(filterBy(builds, { os: state.os }), 'arch', ARCH_ORDER);
    state.arch = pick(arches, state.arch);
    var phps = uniqueSorted(filterBy(builds, { os: state.os, arch: state.arch }), 'php');
    state.php = pick(phps, state.php);
    var formats = uniqueSorted(filterBy(builds, { os: state.os, arch: state.arch, php: state.php }), 'format', FORMAT_ORDER);
    state.format = pick(formats, state.format);
    return { oses: oses, arches: arches, phps: phps, formats: formats };
  }

  function buildRow(labelText, values, current, labelMap, onPick) {
    var row = el('div', 'db-row');
    row.appendChild(el('span', 'db-label', labelText));
    var group = el('div', 'db-options');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', labelText);
    for (var i = 0; i < values.length; i += 1) {
      (function (val) {
        var active = val === current;
        var btn = el('button', 'db-opt' + (active ? ' is-active' : ''), (labelMap && labelMap[val]) || val);
        btn.type = 'button';
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
        btn.setAttribute('data-sfx', 'none');
        btn.addEventListener('click', function () {
          if (val === current) return;
          onPick(val);
          playToggleSfx();
          render();
        });
        group.appendChild(btn);
      })(values[i]);
    }
    row.appendChild(group);
    return row;
  }

  function render() {
    var opts = normalize();
    var frag = document.createDocumentFragment();

    frag.appendChild(buildRow(labels.os || 'Operating system', opts.oses, state.os, OS_LABELS, function (v) { state.os = v; }));
    frag.appendChild(buildRow(labels.arch || 'Architecture', opts.arches, state.arch, ARCH_LABELS, function (v) { state.arch = v; }));
    frag.appendChild(buildRow(labels.php || 'PHP version', opts.phps, state.php, null, function (v) { state.php = v; }));
    frag.appendChild(buildRow(labels.format || 'Format', opts.formats, state.format, FORMAT_LABELS, function (v) { state.format = v; }));

    var match = filterBy(builds, state)[0];
    if (match) {
      var actions = el('div', 'db-actions');
      var dl = el('a', 'primary-action db-button');
      dl.href = match.url;
      dl.appendChild(el('span', '', labels.download || 'Download Rapira'));
      dl.appendChild(el('span', 'db-version tabular', 'v' + match.version));
      actions.appendChild(dl);

      var nightlyMatch = filterBy(nightlies, state)[0];
      var nightlyPageUrl = state.os === 'windows' ? WIN_NIGHTLY_URL : NIGHTLY_URL;
      if (nightlyMatch) {
        var split = el('div', 'db-split');
        var nBtn = el('a', 'db-nightly');
        nBtn.href = nightlyMatch.url;
        nBtn.textContent = (labels.nightly || 'Nightly') + ' v' + String(nightlyMatch.version || '').replace(/-nightly\..*$/, '');
        var nPage = el('a', 'db-nightly db-nightly-page', '↗');
        nPage.href = nightlyPageUrl;
        nPage.target = '_blank';
        nPage.rel = 'noopener';
        nPage.setAttribute('aria-label', labels.nightlyPage || 'Open nightly release page');
        split.appendChild(nBtn);
        split.appendChild(nPage);
        actions.appendChild(split);
      } else {
        var nLink = el('a', 'db-nightly db-split', (labels.nightly || 'Nightly') + ' ↗');
        nLink.href = nightlyPageUrl;
        nLink.target = '_blank';
        nLink.rel = 'noopener';
        actions.appendChild(nLink);
      }
      frag.appendChild(actions);

      var meta = el('div', 'db-meta');
      meta.appendChild(el('p', 'db-file tabular', match.name + ' · ' + formatMb(match.size)));
      if (match.sha256) {
        var shaRow = el('div', 'db-sha');
        shaRow.appendChild(el('span', '', 'SHA-256'));
        shaRow.appendChild(el('code', 'tabular', match.sha256));
        var copyBtn = el('button', 'inline-action', labels.copySha || 'Copy');
        copyBtn.type = 'button';
        copyBtn.setAttribute('data-copy-text', match.sha256);
        copyBtn.setAttribute('data-label', labels.copySha || 'Copy');
        copyBtn.setAttribute('data-copied', labels.copied || 'Copied');
        shaRow.appendChild(copyBtn);
        meta.appendChild(shaRow);
      }
      frag.appendChild(meta);
    }

    if (state.os !== 'linux') {
      var tpl = document.getElementById('tpl-dev-note');
      if (tpl && tpl.content && typeof tpl.content.cloneNode === 'function') {
        frag.appendChild(tpl.content.cloneNode(true));
      }
    }

    root.replaceChildren(frag);
  }

  render();
})();
