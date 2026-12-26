(function () {
  'use strict';

  var SHIFT_TABLE = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
  var K_TABLE = new Uint32Array(64);
  for (var ki = 0; ki < 64; ki += 1) {
    K_TABLE[ki] = Math.floor(Math.abs(Math.sin(ki + 1)) * 4294967296) >>> 0;
  }

  function md5(str) {
    var bytes = new TextEncoder().encode(String(str));
    var bitLen = bytes.length * 8;
    var paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
    var buf = new Uint8Array(paddedLen);
    buf.set(bytes);
    buf[bytes.length] = 0x80;

    var view = new DataView(buf.buffer);
    view.setUint32(paddedLen - 8, bitLen >>> 0, true);
    view.setUint32(paddedLen - 4, Math.floor(bitLen / 4294967296) >>> 0, true);

    var a0 = 0x67452301;
    var b0 = 0xefcdab89;
    var c0 = 0x98badcfe;
    var d0 = 0x10325476;
    var m = new Uint32Array(16);

    for (var offset = 0; offset < paddedLen; offset += 64) {
      for (var w = 0; w < 16; w += 1) {
        m[w] = view.getUint32(offset + w * 4, true);
      }
      var a = a0;
      var b = b0;
      var c = c0;
      var d = d0;
      for (var i = 0; i < 64; i += 1) {
        var f;
        var g;
        if (i < 16) {
          f = (b & c) | (~b & d);
          g = i;
        } else if (i < 32) {
          f = (d & b) | (~d & c);
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          f = b ^ c ^ d;
          g = (3 * i + 5) % 16;
        } else {
          f = c ^ (b | ~d);
          g = (7 * i) % 16;
        }
        var temp = d;
        d = c;
        c = b;
        var sum = (a + (f >>> 0) + K_TABLE[i] + m[g]) >>> 0;
        var s = SHIFT_TABLE[i];
        var rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
        b = (b + rot) >>> 0;
        a = temp;
      }
      a0 = (a0 + a) >>> 0;
      b0 = (b0 + b) >>> 0;
      c0 = (c0 + c) >>> 0;
      d0 = (d0 + d) >>> 0;
    }

    var words = [a0, b0, c0, d0];
    var hex = '';
    for (var wi = 0; wi < 4; wi += 1) {
      var val = words[wi];
      for (var bi = 0; bi < 4; bi += 1) {
        var byte = (val >>> (bi * 8)) & 0xff;
        hex += (byte < 16 ? '0' : '') + byte.toString(16);
      }
    }
    return hex;
  }

  function writeOutput(obj) {
    var el = document.getElementById('out');
    if (el) {
      el.textContent = JSON.stringify(obj);
    }
  }

  function base64ToUtf8(b64) {
    if (!b64) return '';
    var clean = String(b64).replace(/\s+/g, '');
    if (!clean) return '';
    var bin = atob(clean);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  function utf8ToBase64(str) {
    var bytes = new TextEncoder().encode(String(str));
    var chunkSize = 8192;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunkSize) {
      var end = Math.min(i + chunkSize, bytes.length);
      var chunk = '';
      for (var j = i; j < end; j += 1) {
        chunk += String.fromCharCode(bytes[j]);
      }
      parts.push(chunk);
    }
    return btoa(parts.join(''));
  }

  function decodeLines(b64) {
    var text = base64ToUtf8(b64);
    if (!text) return [];
    var rawLines = text.split(/\r?\n/);
    var out = [];
    for (var i = 0; i < rawLines.length; i += 1) {
      if (rawLines[i].length > 0) out.push(rawLines[i]);
    }
    return out;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  var MANAGED_MEMO_RE = /^src\/memos\/\d{4}-\d{2}\/\d{14}(?:-\d+)?\.md$/;
  var MANAGED_IMG_RE = /^[0-9a-f]{32}\.(?:jpe?g|png|gif|webp)$/i;
  var SECOND_KEY_RE = /^(\d{4}-\d{2}\/\d{14})(?:-\d+)?\.md$/;
  var IMG_TOKEN_RE = /^[A-Za-z0-9_]+$/;
  var TZ_OFFSET_RE = /(Z|[+-]\d{2}:?\d{2})$/i;

  function formatUtcPlus8(isoStr) {
    var raw = String(isoStr || '').trim();
    if (!raw) throw new Error('Missing ISO timestamp');
    if (!TZ_OFFSET_RE.test(raw)) {
      throw new Error('ISO timestamp missing explicit timezone offset: ' + raw);
    }
    var normalized = raw.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    var parsed = new Date(normalized);
    var epoch = parsed.getTime();
    if (Number.isNaN(epoch)) {
      throw new Error('Invalid ISO timestamp: ' + raw);
    }
    var shifted = new Date(epoch + 8 * 3600 * 1000);
    var yyyy = String(shifted.getUTCFullYear());
    var mm = pad2(shifted.getUTCMonth() + 1);
    var dd = pad2(shifted.getUTCDate());
    var hh = pad2(shifted.getUTCHours());
    var mi = pad2(shifted.getUTCMinutes());
    var ss = pad2(shifted.getUTCSeconds());
    return {
      epoch: epoch,
      monthFolder: yyyy + '-' + mm,
      slug: yyyy + mm + dd + hh + mi + ss,
      localIso: yyyy + '-' + mm + '-' + dd + 'T' + hh + ':' + mi + ':' + ss + '+08:00'
    };
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function assertSafeRelPath(relPath) {
    if (!relPath || relPath.charAt(0) === '/' || relPath.indexOf('..') !== -1 || relPath.indexOf('\\') !== -1) {
      throw new Error('Unsafe relative note path: ' + relPath);
    }
  }

  function assertSafeFileName(fileName) {
    if (!fileName || fileName.indexOf('/') !== -1 || fileName.indexOf('\\') !== -1 || fileName === '..' || fileName === '.') {
      throw new Error('Unsafe image filename: ' + fileName);
    }
  }

  function collapseBlankLinesOutsideCode(md) {
    var lines = String(md).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var fenceMarker = '';
    var blankRun = 0;

    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var fenceMatch = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        if (!fenceMarker) {
          fenceMarker = fenceMatch[1];
        } else if (
          fenceMatch[1].charAt(0) === fenceMarker.charAt(0) &&
          fenceMatch[1].length >= fenceMarker.length &&
          fenceMatch[2].trim() === ''
        ) {
          fenceMarker = '';
        }
        blankRun = 0;
        out.push(line);
        continue;
      }

      if (fenceMarker) {
        out.push(line);
        continue;
      }

      if (line.trim() === '') {
        blankRun += 1;
        if (blankRun <= 1) out.push('');
      } else {
        blankRun = 0;
        out.push(line);
      }
    }

    return out.join('\n').trim();
  }

  function collectTrackedManifestImages(manifest) {
    var map = Object.create(null);
    var keys = Object.keys(manifest || {});
    for (var i = 0; i < keys.length; i += 1) {
      var entry = manifest[keys[i]];
      if (entry && Array.isArray(entry.images)) {
        for (var j = 0; j < entry.images.length; j += 1) {
          map[entry.images[j]] = true;
        }
      }
    }
    return map;
  }

  function matchesCandidateMemoPath(remotePath, monthFolder, slug) {
    var prefix = 'src/memos/' + monthFolder + '/' + slug;
    if (remotePath === prefix + '.md') return true;
    if (remotePath.indexOf(prefix + '-') === 0) {
      return /^\d+\.md$/i.test(remotePath.slice(prefix.length + 1));
    }
    return false;
  }

  function planNotes(input) {
    var folderOverride = base64ToUtf8(input.folderOverrideB64).trim();
    var remoteTreeRaw = base64ToUtf8(input.remoteTreeB64).trim();
    if (!remoteTreeRaw) {
      throw new Error('Empty remote tree response');
    }
    var remoteTreeObj = JSON.parse(remoteTreeRaw);
    if (!remoteTreeObj || !Array.isArray(remoteTreeObj.tree)) {
      throw new Error('Invalid remote tree response: missing tree array');
    }
    if (remoteTreeObj.truncated) {
      throw new Error('Remote tree response is truncated; aborting sync to prevent false deletions');
    }

    var hasRemoteManifest = false;
    var remoteMemos = [];
    var remoteMemoSet = Object.create(null);
    var remoteImages = Object.create(null);
    var existingImages = Object.create(null);

    for (var t = 0; t < remoteTreeObj.tree.length; t += 1) {
      var item = remoteTreeObj.tree[t];
      if (!item || item.type !== 'blob' || typeof item.path !== 'string') continue;
      if (item.path === 'src/memos/.sync-manifest.json') {
        hasRemoteManifest = true;
        continue;
      }
      if (item.path.indexOf('src/memos/images/') === 0) {
        var imgName = item.path.slice('src/memos/images/'.length);
        if (imgName && imgName.indexOf('/') === -1 && imgName.charAt(0) !== '.') {
          remoteImages[imgName] = item.sha || true;
          existingImages[imgName] = true;
          existingImages[imgName.replace(/\./g, '_')] = true;
        }
      } else if (item.path.indexOf('src/memos/') === 0 && /\.md$/i.test(item.path)) {
        remoteMemos.push(item.path);
        remoteMemoSet[item.path] = true;
      }
    }

    var manifestRaw = base64ToUtf8(input.manifestRespB64).trim();
    var oldManifest = {};
    if (manifestRaw) {
      var manifestObj = JSON.parse(manifestRaw);
      if (typeof manifestObj.content === 'string') {
        var decodedManifest = JSON.parse(base64ToUtf8(manifestObj.content));
        if (!isPlainObject(decodedManifest)) {
          throw new Error('Invalid .sync-manifest.json payload');
        }
        oldManifest = decodedManifest;
      } else if (hasRemoteManifest) {
        throw new Error('Remote .sync-manifest.json exists in tree but could not be loaded');
      } else if (
        manifestObj.status === 404 ||
        manifestObj.status === '404' ||
        /not found/i.test(String(manifestObj.message || ''))
      ) {
        oldManifest = {};
      } else if (manifestObj.message) {
        throw new Error('Manifest fetch failed: ' + String(manifestObj.message));
      }
    } else if (hasRemoteManifest) {
      throw new Error('Remote .sync-manifest.json exists in tree but response was empty');
    }

    var trackedManifestImages = collectTrackedManifestImages(oldManifest);
    var managedRemoteImages = [];
    var allRemoteImgNames = Object.keys(remoteImages);
    for (var ri = 0; ri < allRemoteImgNames.length; ri += 1) {
      var imgKey = allRemoteImgNames[ri];
      if (trackedManifestImages[imgKey] || MANAGED_IMG_RE.test(imgKey)) {
        managedRemoteImages.push(imgKey);
      }
    }

    var metaLines = decodeLines(input.notesMetaB64);
    var hasIntentionalExclusion = false;
    var activeNotes = [];

    for (var i = 0; i < metaLines.length; i += 1) {
      var parts = metaLines[i].split('|');
      if (parts.length < 5) {
        throw new Error('Malformed notesMeta line at index ' + i);
      }
      var idx = parseInt(parts[0], 10);
      if (Number.isNaN(idx) || idx < 1) {
        throw new Error('Invalid note list index: ' + parts[0]);
      }
      var name = base64ToUtf8(parts[1]);
      var folder = base64ToUtf8(parts[2]);
      var createdIso = base64ToUtf8(parts[3]).trim();
      var modifiedIso = base64ToUtf8(parts[4]).trim();

      if (folderOverride && folder.trim() !== folderOverride) {
        continue;
      }
      var created = formatUtcPlus8(createdIso);
      var modified = formatUtcPlus8(modifiedIso);

      if (name.trimStart().indexOf('_') === 0 || /\[DEL\]/i.test(name)) {
        for (var rm = 0; rm < remoteMemos.length; rm += 1) {
          if (matchesCandidateMemoPath(remoteMemos[rm], created.monthFolder, created.slug)) {
            hasIntentionalExclusion = true;
            break;
          }
        }
        continue;
      }

      activeNotes.push({
        idx: idx,
        nameB64: parts[1],
        createdEpoch: created.epoch,
        monthFolder: created.monthFolder,
        slug: created.slug,
        secondKey: created.monthFolder + '/' + created.slug,
        createdLocalIso: created.localIso,
        modifiedLocalIso: modified.localIso
      });
    }

    activeNotes.sort(function (a, b) {
      if (a.createdEpoch !== b.createdEpoch) return a.createdEpoch - b.createdEpoch;
      return a.idx - b.idx;
    });

    var prevBySecond = Object.create(null);
    var oldKeys = Object.keys(oldManifest).sort();
    for (var ok = 0; ok < oldKeys.length; ok += 1) {
      var mOld = oldKeys[ok].match(SECOND_KEY_RE);
      if (mOld) {
        var sk = mOld[1];
        if (!prevBySecond[sk]) prevBySecond[sk] = [];
        prevBySecond[sk].push(oldKeys[ok]);
      }
    }

    var activeBySecond = Object.create(null);
    for (var an = 0; an < activeNotes.length; an += 1) {
      var aNote = activeNotes[an];
      if (!activeBySecond[aNote.secondKey]) activeBySecond[aNote.secondKey] = [];
      activeBySecond[aNote.secondKey].push(aNote);
    }

    var activeRelPaths = [];
    var unchangedManifest = {};
    var todoNotes = [];
    var collisionGroups = {};
    var emptyBodyMd5 = md5('');

    var secondKeys = Object.keys(activeBySecond).sort();
    for (var sIdx = 0; sIdx < secondKeys.length; sIdx += 1) {
      var secondKey = secondKeys[sIdx];
      var group = activeBySecond[secondKey];
      var defaultPaths = [];
      for (var g = 0; g < group.length; g += 1) {
        defaultPaths.push(g === 0 ? secondKey + '.md' : secondKey + '-' + (g + 1) + '.md');
      }
      var prevKeys = prevBySecond[secondKey] || [];
      var needsReconcile = false;
      if (prevKeys.length > 0) {
        if (prevKeys.length !== defaultPaths.length) {
          needsReconcile = true;
        } else {
          for (var cmp = 0; cmp < defaultPaths.length; cmp += 1) {
            if (prevKeys[cmp] !== defaultPaths[cmp]) {
              needsReconcile = true;
              break;
            }
          }
        }
      }
      if (needsReconcile) {
        collisionGroups[secondKey] = {
          provisionalPaths: defaultPaths,
          prevPaths: prevKeys
        };
      }

      for (var gi = 0; gi < group.length; gi += 1) {
        var note = group[gi];
        var relPath = defaultPaths[gi];
        activeRelPaths.push(relPath);

        var fullPath = 'src/memos/' + relPath;
        var prev = oldManifest[relPath];
        var prevSeenModified = prev ? (prev.seenModifiedLocalIso || prev.modifiedLocalIso || prev.modifiedUtc || '') : '';
        var allImgsPresent = Boolean(prev && Array.isArray(prev.images));
        if (allImgsPresent) {
          for (var pi = 0; pi < prev.images.length; pi += 1) {
            if (!remoteImages[prev.images[pi]] || prev.images[pi].indexOf(emptyBodyMd5 + '.') === 0) {
              allImgsPresent = false;
              break;
            }
          }
        }

        if (
          !needsReconcile &&
          remoteMemoSet[fullPath] &&
          prev &&
          prev.bodyMd5 &&
          prev.bodyMd5 !== emptyBodyMd5 &&
          prevSeenModified === note.modifiedLocalIso &&
          allImgsPresent
        ) {
          unchangedManifest[relPath] = prev;
        } else {
          todoNotes.push({
            idx: note.idx,
            relPath: relPath,
            nameB64: note.nameB64,
            createdLocalIso: note.createdLocalIso,
            modifiedLocalIso: note.modifiedLocalIso
          });
        }
      }
    }

    var confirmEmptyWipe =
      activeNotes.length === 0 &&
      (remoteMemos.length > 0 || managedRemoteImages.length > 0) &&
      !hasIntentionalExclusion;
    var stateObj = {
      activeRelPaths: activeRelPaths,
      unchangedManifest: unchangedManifest,
      oldManifest: oldManifest,
      remoteMemos: remoteMemos,
      remoteImages: remoteImages,
      collisionGroups: collisionGroups
    };

    return {
      ok: true,
      okFlag: '1',
      confirmEmptyWipe: confirmEmptyWipe,
      confirmEmptyFlag: confirmEmptyWipe ? '1' : '0',
      remoteMemoCount: remoteMemos.length,
      todoNotes: todoNotes,
      existingImages: existingImages,
      stateB64: utf8ToBase64(JSON.stringify(stateObj))
    };
  }

  function sortObjectKeys(obj) {
    var keys = Object.keys(obj).sort();
    var sorted = {};
    for (var i = 0; i < keys.length; i += 1) {
      sorted[keys[i]] = obj[keys[i]];
    }
    return sorted;
  }

  function buildTree(input) {
    var baseTreeSha = String(input.baseTreeSha || '').trim();
    if (!baseTreeSha) {
      throw new Error('Missing baseTreeSha');
    }
    var stateRaw = base64ToUtf8(input.stateB64).trim();
    if (!stateRaw) {
      throw new Error('Missing stateB64');
    }
    var state = JSON.parse(stateRaw);
    var activeRelPaths = Array.isArray(state.activeRelPaths) ? state.activeRelPaths : [];
    var oldManifest = isPlainObject(state.oldManifest) ? state.oldManifest : {};
    var unchangedManifest = isPlainObject(state.unchangedManifest) ? state.unchangedManifest : {};
    var remoteMemos = Array.isArray(state.remoteMemos) ? state.remoteMemos : [];
    var remoteImages = isPlainObject(state.remoteImages) ? state.remoteImages : {};
    var collisionGroups = isPlainObject(state.collisionGroups) ? state.collisionGroups : {};
    var trackedManifestImages = collectTrackedManifestImages(oldManifest);
    var emptyBodyMd5 = md5('');

    var remoteMemoSet = Object.create(null);
    for (var rm = 0; rm < remoteMemos.length; rm += 1) {
      remoteMemoSet[remoteMemos[rm]] = true;
    }

    var activeRelSet = Object.create(null);
    for (var ar = 0; ar < activeRelPaths.length; ar += 1) {
      var rp = activeRelPaths[ar];
      assertSafeRelPath(rp);
      activeRelSet[rp] = true;
    }

    var uploadedMap = Object.create(null);
    var uploadedLines = decodeLines(input.uploadedImgsB64);
    for (var ui = 0; ui < uploadedLines.length; ui += 1) {
      var uParts = uploadedLines[ui].split('|');
      if (uParts.length < 2) {
        throw new Error('Malformed uploadedImgs line at index ' + ui);
      }
      var uName = uParts[0].trim();
      var uSha = uParts[1].trim();
      assertSafeFileName(uName);
      if (!uSha) throw new Error('Missing git blob SHA for image: ' + uName);
      uploadedMap[uName] = uSha;
    }

    var nextManifest = {};
    var seenCoverage = Object.create(null);
    var unchangedKeys = Object.keys(unchangedManifest);
    for (var uk = 0; uk < unchangedKeys.length; uk += 1) {
      var uKey = unchangedKeys[uk];
      nextManifest[uKey] = unchangedManifest[uKey];
      seenCoverage[uKey] = true;
    }

    var processedByProvisional = Object.create(null);
    var processedRecords = [];
    var processedImgRefs = Object.create(null);

    var processedLines = decodeLines(input.processedB64);
    for (var pi = 0; pi < processedLines.length; pi += 1) {
      var pParts = processedLines[pi].split('|');
      if (pParts.length < 5) {
        throw new Error('Malformed processed line at index ' + pi);
      }
      var provRelPath = pParts[0].trim();
      assertSafeRelPath(provRelPath);
      if (!activeRelSet[provRelPath]) {
        throw new Error('Processed note is not in activeRelPaths: ' + provRelPath);
      }
      if (processedByProvisional[provRelPath]) {
        throw new Error('Duplicate processed note path: ' + provRelPath);
      }
      if (seenCoverage[provRelPath]) {
        throw new Error('Processed note overlaps unchangedManifest: ' + provRelPath);
      }
      var createdLocalIso = pParts[2].trim();
      var modifiedLocalIso = pParts[3].trim();
      var rawMarkdown = base64ToUtf8(pParts[4]);
      var imgsField = pParts.length >= 6 ? pParts[5] : '';
      var imgToken = pParts.length >= 7 && pParts[6].trim() ? pParts[6].trim() : 'MOIRE_IMG';
      if (!IMG_TOKEN_RE.test(imgToken)) {
        throw new Error('Invalid imgToken: ' + imgToken);
      }

      var rawImgs = imgsField ? imgsField.split(',') : [];
      var imgs = [];
      for (var im = 0; im < rawImgs.length; im += 1) {
        var trimmedImg = rawImgs[im].trim();
        if (!trimmedImg) continue;
        assertSafeFileName(trimmedImg);
        imgs.push(trimmedImg);
        processedImgRefs[trimmedImg] = true;
      }

      var usedImgIndices = Object.create(null);
      var placeholderRe = new RegExp('\\{\\{' + imgToken + '_(\\d+)\\}\\}', 'g');
      var replaced = rawMarkdown.replace(placeholderRe, function (_, numStr) {
        var imgIdx = parseInt(numStr, 10) - 1;
        if (imgIdx >= 0 && imgIdx < imgs.length) {
          usedImgIndices[imgIdx] = true;
          return '![](../images/' + imgs[imgIdx] + ')';
        }
        return '';
      });

      var extraImages = [];
      for (var ex = 0; ex < imgs.length; ex += 1) {
        if (!usedImgIndices[ex]) {
          extraImages.push('![](../images/' + imgs[ex] + ')');
        }
      }
      var combined = replaced;
      if (extraImages.length) {
        combined = (combined.trim() ? combined.trim() + '\n\n' : '') + extraImages.join('\n\n');
      }
      var finalMarkdown = collapseBlankLinesOutsideCode(combined);
      var bodyMd5 = md5(finalMarkdown);
      var rec = {
        provisionalRelPath: provRelPath,
        resolvedRelPath: provRelPath,
        createdLocalIso: createdLocalIso,
        modifiedLocalIso: modifiedLocalIso,
        finalMarkdown: finalMarkdown,
        bodyMd5: bodyMd5,
        imgs: imgs
      };
      processedByProvisional[provRelPath] = rec;
      processedRecords.push(rec);
      seenCoverage[provRelPath] = true;
    }

    // Completeness check: keys(unchangedManifest) ∪ processedPaths === activeRelPaths
    for (var ck = 0; ck < activeRelPaths.length; ck += 1) {
      if (!seenCoverage[activeRelPaths[ck]]) {
        throw new Error('Incomplete sync payload: missing processed result for ' + activeRelPaths[ck]);
      }
    }
    var covKeys = Object.keys(seenCoverage);
    if (covKeys.length !== activeRelPaths.length) {
      throw new Error('Incomplete sync payload: coverage count mismatch');
    }

    // Resolve same-second collision groups using bodyMd5 against oldManifest
    var resolvedActiveRelPaths = [];
    var provisionalToResolved = Object.create(null);
    var cgKeys = Object.keys(collisionGroups).sort();
    for (var ci = 0; ci < cgKeys.length; ci += 1) {
      var cgSecond = cgKeys[ci];
      var cg = collisionGroups[cgSecond];
      var provPaths = Array.isArray(cg.provisionalPaths) ? cg.provisionalPaths : [];
      var prevPaths = Array.isArray(cg.prevPaths) ? cg.prevPaths : [];

      var usedPrev = Object.create(null);
      var unmatched = [];
      for (var pp = 0; pp < provPaths.length; pp += 1) {
        var pRec = processedByProvisional[provPaths[pp]];
        if (!pRec) {
          throw new Error('Missing collision group record for ' + provPaths[pp]);
        }
        var matchedPrev = '';
        for (var pv = 0; pv < prevPaths.length; pv += 1) {
          var cand = prevPaths[pv];
          if (usedPrev[cand]) continue;
          if (oldManifest[cand] && oldManifest[cand].bodyMd5 === pRec.bodyMd5) {
            matchedPrev = cand;
            break;
          }
        }
        if (matchedPrev) {
          usedPrev[matchedPrev] = true;
          pRec.resolvedRelPath = matchedPrev;
          provisionalToResolved[provPaths[pp]] = matchedPrev;
        } else {
          unmatched.push(pRec);
        }
      }

      var unusedPrev = [];
      for (var up = 0; up < prevPaths.length; up += 1) {
        if (!usedPrev[prevPaths[up]]) unusedPrev.push(prevPaths[up]);
      }

      if (unmatched.length > 0) {
        if (prevPaths.length === 1 && provPaths.length === 1 && unusedPrev.length === 1) {
          unmatched[0].resolvedRelPath = unusedPrev[0];
          provisionalToResolved[unmatched[0].provisionalRelPath] = unusedPrev[0];
          usedPrev[unusedPrev[0]] = true;
        } else if (unusedPrev.length === 0) {
          var assigned = Object.create(null);
          var usedKeys = Object.keys(usedPrev);
          for (var uki = 0; uki < usedKeys.length; uki += 1) assigned[usedKeys[uki]] = true;
          for (var um = 0; um < unmatched.length; um += 1) {
            var slot = 1;
            var freePath = cgSecond + '.md';
            while (assigned[freePath]) {
              slot += 1;
              freePath = cgSecond + '-' + slot + '.md';
            }
            assigned[freePath] = true;
            unmatched[um].resolvedRelPath = freePath;
            provisionalToResolved[unmatched[um].provisionalRelPath] = freePath;
          }
        } else {
          throw new Error(
            'Ambiguous same-second collision at ' + cgSecond +
            ': cannot safely map ' + unmatched.length + ' modified/new note(s) to ' +
            unusedPrev.length + ' existing entry/entries'
          );
        }
      }
    }

    var activeFullPathSet = Object.create(null);
    for (var ra = 0; ra < activeRelPaths.length; ra += 1) {
      var origRp = activeRelPaths[ra];
      var finalRp = provisionalToResolved[origRp] || origRp;
      resolvedActiveRelPaths.push(finalRp);
      activeFullPathSet['src/memos/' + finalRp] = true;
    }

    var treeEntries = [];
    var addedCount = 0;
    var updatedCount = 0;
    var deletedCount = 0;
    var addedImgCount = 0;
    var deletedImgCount = 0;

    for (var rIdx = 0; rIdx < processedRecords.length; rIdx += 1) {
      var itemRec = processedRecords[rIdx];
      var relPath = itemRec.resolvedRelPath;
      var fullPath = 'src/memos/' + relPath;
      var existsRemotely = Boolean(remoteMemoSet[fullPath]);
      var prev = oldManifest[relPath];

      if (
        prev &&
        ((prev.bodyMd5 && prev.bodyMd5 !== emptyBodyMd5) || (Array.isArray(prev.images) && prev.images.length > 0)) &&
        itemRec.finalMarkdown === '' &&
        itemRec.imgs.length === 0
      ) {
        throw new Error('Empty export rejected for previously non-empty note: ' + relPath);
      }

      if (!(existsRemotely && prev && prev.bodyMd5 === itemRec.bodyMd5)) {
        var content =
          '---\n' +
          'created: ' + itemRec.createdLocalIso + '\n' +
          'modified: ' + itemRec.modifiedLocalIso + '\n' +
          '---\n\n' +
          itemRec.finalMarkdown + '\n';
        treeEntries.push({
          path: fullPath,
          mode: '100644',
          type: 'blob',
          content: content
        });
        if (existsRemotely) {
          updatedCount += 1;
        } else {
          addedCount += 1;
        }
        nextManifest[relPath] = {
          createdLocalIso: itemRec.createdLocalIso,
          modifiedLocalIso: itemRec.modifiedLocalIso,
          seenModifiedLocalIso: itemRec.modifiedLocalIso,
          bodyMd5: itemRec.bodyMd5,
          images: itemRec.imgs
        };
      } else {
        nextManifest[relPath] = {
          createdLocalIso: prev.createdLocalIso || itemRec.createdLocalIso,
          modifiedLocalIso: prev.modifiedLocalIso || itemRec.modifiedLocalIso,
          seenModifiedLocalIso: itemRec.modifiedLocalIso,
          bodyMd5: itemRec.bodyMd5,
          images: itemRec.imgs
        };
      }
    }

    var allActiveHaveImages = true;
    var referencedImages = Object.create(null);
    for (var ai = 0; ai < resolvedActiveRelPaths.length; ai += 1) {
      var activeRp = resolvedActiveRelPaths[ai];
      var entry = nextManifest[activeRp];
      if (!entry || !Array.isArray(entry.images)) {
        allActiveHaveImages = false;
        continue;
      }
      for (var ri = 0; ri < entry.images.length; ri += 1) {
        referencedImages[entry.images[ri]] = true;
      }
    }

    var pushedImages = Object.create(null);
    var refNames = Object.keys(referencedImages);
    for (var rf = 0; rf < refNames.length; rf += 1) {
      var fileName = refNames[rf];
      if (remoteImages[fileName]) continue;
      if (uploadedMap[fileName] && !pushedImages[fileName]) {
        pushedImages[fileName] = true;
        treeEntries.push({
          path: 'src/memos/images/' + fileName,
          mode: '100644',
          type: 'blob',
          sha: uploadedMap[fileName]
        });
        addedImgCount += 1;
      } else if (processedImgRefs[fileName]) {
        throw new Error('Missing uploaded blob SHA for referenced image: ' + fileName);
      }
    }

    for (var dr = 0; dr < remoteMemos.length; dr += 1) {
      var remotePath = remoteMemos[dr];
      if (activeFullPathSet[remotePath]) continue;
      var remoteRel = remotePath.slice('src/memos/'.length);
      if (oldManifest[remoteRel] || MANAGED_MEMO_RE.test(remotePath)) {
        treeEntries.push({
          path: remotePath,
          mode: '100644',
          type: 'blob',
          sha: null
        });
        deletedCount += 1;
      }
    }

    if (allActiveHaveImages) {
      var remoteImgNames = Object.keys(remoteImages);
      for (var di = 0; di < remoteImgNames.length; di += 1) {
        var rImg = remoteImgNames[di];
        if (!referencedImages[rImg] && (trackedManifestImages[rImg] || MANAGED_IMG_RE.test(rImg))) {
          treeEntries.push({
            path: 'src/memos/images/' + rImg,
            mode: '100644',
            type: 'blob',
            sha: null
          });
          deletedImgCount += 1;
        }
      }
    }

    var hasChanges =
      addedCount > 0 ||
      updatedCount > 0 ||
      deletedCount > 0 ||
      addedImgCount > 0 ||
      deletedImgCount > 0;

    if (!hasChanges) {
      return {
        ok: true,
        okFlag: '1',
        hasChanges: false,
        hasChangesFlag: '0',
        summary: '已是最新，无需同步'
      };
    }

    treeEntries.push({
      path: 'src/memos/.sync-manifest.json',
      mode: '100644',
      type: 'blob',
      content: JSON.stringify(sortObjectKeys(nextManifest), null, 2) + '\n'
    });

    var summaryParts = [];
    if (addedCount) summaryParts.push('新增 ' + addedCount);
    if (updatedCount) summaryParts.push('更新 ' + updatedCount);
    if (deletedCount) summaryParts.push('删除 ' + deletedCount);
    if (addedImgCount || deletedImgCount) {
      var imgParts = [];
      if (addedImgCount) imgParts.push('+' + addedImgCount);
      if (deletedImgCount) imgParts.push('-' + deletedImgCount);
      summaryParts.push('图片 ' + imgParts.join(' '));
    }
    var summary = summaryParts.join('，');
    var commitMessage = 'sync(notes): ' + summary;

    var headCommitSha = typeof input.headCommitSha === 'string' ? input.headCommitSha.trim() : '';
    if (!headCommitSha || !/^[0-9a-f]{40}$/i.test(headCommitSha)) {
      throw new Error('Invalid or missing headCommitSha for commit payload.');
    }
    var botName = input.botNameB64 ? base64ToUtf8(input.botNameB64).trim() : '';
    var botEmail = input.botEmailB64 ? base64ToUtf8(input.botEmailB64).trim() : '';
    if (!botName || !botEmail) {
      throw new Error('Missing botName or botEmail for commit payload.');
    }

    var commitTemplateJson = JSON.stringify({
      message: commitMessage,
      tree: '__MOIRE_NEW_TREE_SHA__',
      parents: [headCommitSha],
      author: { name: botName, email: botEmail },
      committer: { name: botName, email: botEmail }
    });

    return {
      ok: true,
      okFlag: '1',
      hasChanges: true,
      hasChangesFlag: '1',
      summary: summary,
      commitMessage: commitMessage,
      commitTemplateJson: commitTemplateJson,
      treePayloadJson: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries
      })
    };
  }

  try {
    var input = JSON.parse(base64ToUtf8(window.IN));
    if (!input || typeof input.mode !== 'string') {
      throw new Error('Missing mode in input JSON');
    }
    if (input.mode === 'plan_notes') {
      writeOutput(planNotes(input));
    } else if (input.mode === 'build_tree') {
      writeOutput(buildTree(input));
    } else {
      throw new Error('Unsupported mode: ' + input.mode);
    }
  } catch (err) {
    writeOutput({
      ok: false,
      okFlag: '0',
      error: String((err && err.message) || err)
    });
  }
})();
