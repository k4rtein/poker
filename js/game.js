/**
     * ============================================================================
     * 1. CRYPTOGRAPHIC TRUE UNBIASED RNG & FISHER-YATES SHUFFLE
     * ============================================================================
     */
    function cryptoRandomInt(maxExclusive) {
      if (maxExclusive <= 1) return 0;
      if (window.crypto && window.crypto.getRandomValues) {
        const range = 0x100000000;
        const limit = range - (range % maxExclusive);
        const buf = new Uint32Array(1);
        let val;
        do {
          window.crypto.getRandomValues(buf);
          val = buf[0];
        } while (val >= limit);
        return val % maxExclusive;
      }
      return Math.floor(Math.random() * maxExclusive);
    }

    function trueRandomShuffle(deck) {
      const arr = [...deck];
      for (let pass = 0; pass < 2; pass++) {
        for (let i = arr.length - 1; i > 0; i--) {
          const j = cryptoRandomInt(i + 1);
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
      }
      return arr;
    }

    /**
     * ============================================================================
     * 2. THREE.JS 3D SCENE: DIRECT 3D CARD PICKING, OPEN/CLOSE HAND, & AVATARS
     * ============================================================================
     */
    function getDefaultCameraDistance() {
      return window.innerWidth <= 760 ? 18.5 : 15.4;
    }

    const threeState = {
      scene: null,
      camera: null,
      renderer: null,
      raycaster: new THREE.Raycaster(),
      pointerNDC: new THREE.Vector2(-99, -99),
      tableGroup: null,
      seatActors: {},
      humanPickableMeshes: [], // Meshes in human's 3D hand for raycasting
      hoveredCardId: null,
      tablePileMeshes: [],
      dummyPileMeshes: [],
      flyingCards: [],
      dealCardMeshes: [],
      dealDeckMeshes: [],
      dealFadeStart: 0,
      particles: [],
      textureCache: {},
      cardGeometryCache: {},
      frameGeometryCache: {},
      sharedCardGeometries: new Set(),
      camLookAt: new THREE.Vector3(0, 0.75, 1.35),
      isDragging: false,
      pointerDownPos: { x: 0, y: 0 },
      prevMouse: { x: 0, y: 0 },
      camYaw: 0,
      camPitch: 0.64,
      camDist: getDefaultCameraDistance(),
      handOpenLerp: 1.0,
      keyboardCardIndex: 0,
      cameraShakeRemaining: 0,
      cameraShakeDuration: 0,
      cameraShakeStrength: 0,
      cameraShakeOffset: new THREE.Vector3(),
      cameraCinematic: null,
      lastFrameTime: 0,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches
    };

    const AVATAR_STYLES = [
      { id: 'human', shirt: 0x10b981, accent: 0xfbbf24, skin: 0xf1c27d, hair: 0x1e293b }, // Saya
      { id: 'ai_0', shirt: 0x3b82f6, accent: 0x93c5fd, skin: 0xe0ac69, hair: 0x0f172a },  // Raka
      { id: 'ai_1', shirt: 0xf97316, accent: 0xfed7aa, skin: 0xd2996c, hair: 0x27272a },  // Dimas
      { id: 'ai_2', shirt: 0xec4899, accent: 0xfbcfe8, skin: 0xf5cba7, hair: 0x4c1d95 }   // Salsa
    ];

    function initThreeScene() {
      const container = document.getElementById('threeCanvasContainer');
      const scene = new THREE.Scene();
      scene.background = null;
      scene.fog = new THREE.FogExp2(0x10291f, 0.008);

      const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 100);
      threeState.scene = scene;
      threeState.camera = camera;
      updateCameraOrbit();

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(renderer.domElement);
      threeState.renderer = renderer;

      // Ambient & Casino Spotlights
      const ambientLight = new THREE.HemisphereLight(0xdaf8e9, 0x241d19, 0.48);
      scene.add(ambientLight);

      const spotLight = new THREE.SpotLight(0xffedc5, 0.95);
      spotLight.position.set(-2, 17, 5);
      spotLight.angle = Math.PI / 2.8;
      spotLight.penumbra = 0.55;
      spotLight.decay = 1.25;
      spotLight.castShadow = true;
      spotLight.shadow.mapSize.width = 1024;
      spotLight.shadow.mapSize.height = 1024;
      scene.add(spotLight);

      const emeraldBounce = new THREE.PointLight(0x58d9a1, 0.55, 20);
      emeraldBounce.position.set(-7, 4.5, 1);
      scene.add(emeraldBounce);

      const warmBounce = new THREE.PointLight(0xf0bc72, 0.45, 18);
      warmBounce.position.set(5, 5, -4);
      scene.add(warmBounce);

      const handReadLight = new THREE.PointLight(0xe4fff0, 0.22, 13);
      handReadLight.position.set(0, 5.6, 6.2);
      scene.add(handReadLight);

      // Build 3D Poker Table
      const tableGroup = new THREE.Group();
      scene.add(tableGroup);
      threeState.tableGroup = tableGroup;

      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x08110b,
        roughness: 0.42,
        metalness: 0.38
      });
      const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(7.02, 7.16, 0.54, 80), baseMat);
      tableBase.position.y = -0.47;
      tableBase.castShadow = true;
      tableBase.receiveShadow = true;
      tableGroup.add(tableBase);

      const feltGeo = new THREE.CylinderGeometry(6.8, 6.8, 0.35, 64);
      const feltMat = new THREE.MeshStandardMaterial({
        color: 0x02150b,
        roughness: 0.9,
        metalness: 0.01
      });
      const feltMesh = new THREE.Mesh(feltGeo, feltMat);
      feltMesh.position.y = -0.18;
      feltMesh.receiveShadow = true;
      tableGroup.add(feltMesh);

      const ringGeo = new THREE.RingGeometry(2.35, 2.46, 64);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x8ddbb3, transparent: true, opacity: 0.16, side: THREE.DoubleSide, toneMapped: false });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.005;
      tableGroup.add(ringMesh);

      const centerSeal = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 0.85, 64),
        new THREE.MeshBasicMaterial({ color: 0x42c879, transparent: true, opacity: 0.12, side: THREE.DoubleSide, toneMapped: false })
      );
      centerSeal.rotation.x = -Math.PI / 2;
      centerSeal.position.y = 0.008;
      tableGroup.add(centerSeal);

      const feltInlay = new THREE.Mesh(
        new THREE.TorusGeometry(6.76, 0.025, 10, 96),
        new THREE.MeshStandardMaterial({ color: 0x35b86a, emissive: 0x063316, metalness: 0.52, roughness: 0.34 })
      );
      feltInlay.rotation.x = Math.PI / 2;
      feltInlay.position.y = -0.005;
      tableGroup.add(feltInlay);

      const rimGeo = new THREE.TorusGeometry(6.92, 0.34, 20, 64);
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0x0b1710,
        roughness: 0.36,
        metalness: 0.38
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.y = 0.04;
      rimMesh.receiveShadow = true;
      rimMesh.castShadow = true;
      tableGroup.add(rimMesh);

      const railTrim = new THREE.Mesh(
        new THREE.TorusGeometry(6.98, 0.045, 10, 96),
        new THREE.MeshStandardMaterial({ color: 0x4bdd82, emissive: 0x0b4a21, metalness: 0.58, roughness: 0.28 })
      );
      railTrim.rotation.x = Math.PI / 2;
      railTrim.position.y = -0.16;
      tableGroup.add(railTrim);

      setup3DPointerInteraction(renderer.domElement);

      window.addEventListener('resize', () => {
        if (!threeState.renderer || !threeState.camera) return;
        threeState.camera.aspect = window.innerWidth / window.innerHeight;
        threeState.camera.updateProjectionMatrix();
        threeState.renderer.setSize(window.innerWidth, window.innerHeight);
      });

      animateThreeLoop();
    }

    /**
     * Direct Raycasting on Human 3D Hand Cards + Camera Dragging
     */
    function setup3DPointerInteraction(domElement) {
      domElement.tabIndex = -1;
      domElement.setAttribute('role', 'application');
      domElement.setAttribute('aria-label', 'Meja permainan 3D');
      domElement.setAttribute('aria-describedby', 'gameControlsHelp');

      const updatePointerNDC = (clientX, clientY) => {
        const rect = domElement.getBoundingClientRect();
        threeState.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        threeState.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      };

      const raycastHumanCards = () => {
        const human = state.players[0];
        if (
          !human ||
          state.currentTurnIndex !== 0 ||
          state.isRoundOver ||
          state.isTransitioning ||
          human.finishRank !== null
        ) return null;
        if (threeState.humanPickableMeshes.length === 0) return null;
        threeState.raycaster.setFromCamera(threeState.pointerNDC, threeState.camera);
        const hits = threeState.raycaster.intersectObjects(threeState.humanPickableMeshes, false);
        if (hits.length > 0) {
          // Pick topmost/frontmost card hit
          hits.sort((a, b) => a.distance - b.distance);
          return hits[0].object;
        }
        return null;
      };

      domElement.addEventListener('keydown', event => {
        const human = state.players[0];
        if (
          !human ||
          state.currentTurnIndex !== 0 ||
          state.isRoundOver ||
          state.isTransitioning ||
          human.finishRank !== null ||
          human.hand.length === 0
        ) return;

        const maxIndex = human.hand.length - 1;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          if (event.key === 'Home') threeState.keyboardCardIndex = 0;
          else if (event.key === 'End') threeState.keyboardCardIndex = maxIndex;
          else {
            const direction = event.key === 'ArrowRight' ? 1 : -1;
            threeState.keyboardCardIndex = Math.max(0, Math.min(maxIndex, threeState.keyboardCardIndex + direction));
          }
          const card = human.hand[threeState.keyboardCardIndex];
          threeState.hoveredCardId = card.id;
          document.getElementById('accessibilityAnnouncer').textContent =
            `Kartu ${threeState.keyboardCardIndex + 1} dari ${human.hand.length}: ${formatCardShort(card)}.`;
          updateHuman3DCardHighlights();
          return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const card = human.hand[threeState.keyboardCardIndex];
          toggleHuman3DCardSelection(card.id);
          const isSelected = state.selectedCardIds.has(card.id);
          document.getElementById('accessibilityAnnouncer').textContent =
            `${formatCardShort(card)} ${isSelected ? 'dipilih' : 'dilepas'}.`;
          return;
        }

        if (event.key === 'Escape' && state.selectedCardIds.size > 0) {
          event.preventDefault();
          clearHumanSelection();
          document.getElementById('accessibilityAnnouncer').textContent = 'Pilihan kartu dibatalkan.';
        }
      });

      domElement.addEventListener('pointerdown', e => {
        threeState.isDragging = true;
        threeState.pointerDownPos = { x: e.clientX, y: e.clientY };
        threeState.prevMouse = { x: e.clientX, y: e.clientY };
        updatePointerNDC(e.clientX, e.clientY);
      });

      window.addEventListener('pointermove', e => {
        updatePointerNDC(e.clientX, e.clientY);

        if (threeState.isDragging) {
          const dx = e.clientX - threeState.prevMouse.x;
          const dy = e.clientY - threeState.prevMouse.y;
          threeState.prevMouse = { x: e.clientX, y: e.clientY };
          threeState.camYaw = Math.max(-1.25, Math.min(1.25, threeState.camYaw - dx * 0.0045));
          threeState.camPitch = Math.max(0.42, Math.min(1.12, threeState.camPitch + dy * 0.004));
          updateCameraOrbit();
          return;
        }

        // Hover feedback on human's 3D hand cards
        const hitMesh = raycastHumanCards();
        threeState.hoveredCardId = hitMesh ? hitMesh.userData.cardId : null;
        domElement.style.cursor = hitMesh ? 'pointer' : 'grab';
      });

      window.addEventListener('pointerup', e => {
        if (!threeState.isDragging) return;
        threeState.isDragging = false;
        const moveDist = Math.hypot(
          e.clientX - threeState.pointerDownPos.x,
          e.clientY - threeState.pointerDownPos.y
        );

        // Treat as a tap/click on 3D card if pointer didn't drag camera
        if (moveDist < 8) {
          updatePointerNDC(e.clientX, e.clientY);
          const hitMesh = raycastHumanCards();
          if (hitMesh && hitMesh.userData.cardId) {
            toggleHuman3DCardSelection(hitMesh.userData.cardId);
          }
        }
      });
    }

    function toggleHuman3DCardSelection(cardId) {
      const human = state.players[0];
      if (
        !human ||
        state.currentTurnIndex !== 0 ||
        state.isRoundOver ||
        state.isTransitioning ||
        human.finishRank !== null
      ) return;
      const cardIndex = human.hand.findIndex(card => card.id === cardId);
      if (cardIndex >= 0) threeState.keyboardCardIndex = cardIndex;
      if (state.selectedCardIds.has(cardId)) {
        state.selectedCardIds.delete(cardId);
      } else {
        state.selectedCardIds.add(cardId);
      }
      updateHuman3DCardHighlights();
      renderActionHUD();
    }

    function triggerCameraShake(strength, duration) {
      threeState.cameraShakeRemaining = Math.max(threeState.cameraShakeRemaining, duration);
      threeState.cameraShakeDuration = Math.max(threeState.cameraShakeDuration, duration);
      threeState.cameraShakeStrength = Math.max(threeState.cameraShakeStrength, strength);
    }

    function triggerSpecialCameraMove(type) {
      if (threeState.reducedMotion) return;

      const duration = SPECIAL_CUTSCENE_DURATION_MS / 1000;
      const moves = {
        BOM: { duration, orbit: Math.PI * 2, pitch: 0.13, distance: -1.45, lookAtX: 0, lookAtY: 0.28, lookAtZ: 0.08 },
        POKER_STOP: { duration, orbit: -Math.PI * 2, pitch: 0.1, distance: -1.05, lookAtX: -0.24, lookAtY: 0.3, lookAtZ: -0.08 },
        JOKER: { duration, orbit: Math.PI * 2, pitch: 0.18, distance: -1.3, lookAtX: 0.18, lookAtY: 0.38, lookAtZ: 0.14 }
      };
      const move = moves[type];
      if (!move) return;
      threeState.cameraCinematic = { ...move, elapsed: 0 };
    }

    function updateCameraOrbit() {
      if (!threeState.camera) return;
      const cinematic = threeState.cameraCinematic;
      const progress = cinematic ? Math.min(1, cinematic.elapsed / cinematic.duration) : 0;
      const easedProgress = progress * progress * (3 - 2 * progress);
      const cinematicPulse = cinematic ? Math.sin(easedProgress * Math.PI) : 0;
      const distance = threeState.camDist + (cinematic ? cinematic.distance * cinematicPulse : 0);
      const pitch = THREE.MathUtils.clamp(
        threeState.camPitch + (cinematic ? cinematic.pitch * cinematicPulse : 0),
        0.35,
        1.2
      );
      const yaw = threeState.camYaw + (cinematic ? cinematic.orbit * easedProgress : 0);
      const y = Math.sin(pitch) * distance;
      const horiz = Math.cos(pitch) * distance;
      const x = Math.sin(yaw) * horiz;
      const z = Math.cos(yaw) * horiz + 0.85;
      threeState.camera.position.set(x, y, z).add(threeState.cameraShakeOffset);
      threeState.camera.lookAt(
        threeState.camLookAt.x + (cinematic ? cinematic.lookAtX * cinematicPulse : 0),
        threeState.camLookAt.y + (cinematic ? cinematic.lookAtY * cinematicPulse : 0),
        threeState.camLookAt.z + (cinematic ? cinematic.lookAtZ * cinematicPulse : 0)
      );
    }

    // Seat coordinates around the 3D table (Seat 0 = Human "Saya" at South)
    function getSeat3DTransform(playerIndex, totalPlayers) {
      if (playerIndex === 0) {
        return {
          seatPos: new THREE.Vector3(0, 0, 7.35),
          handPos: new THREE.Vector3(0, 2.35, 5.55),
          rotY: 0
        };
      }
      const aiCount = totalPlayers - 1;
      const aiIdx = playerIndex - 1;
      const spread = aiCount === 1 ? 0 : Math.PI * 0.76;
      const angle = aiCount === 1 ? 0 : -spread / 2 + (aiIdx / (aiCount - 1)) * spread;

      const seatRadius = 7.25;
      const handRadius = 5.45;
      return {
        seatPos: new THREE.Vector3(Math.sin(angle) * seatRadius, 0, -Math.cos(angle) * seatRadius),
        handPos: new THREE.Vector3(Math.sin(angle) * handRadius, 1.35, -Math.cos(angle) * handRadius),
        rotY: -angle
      };
    }

    function create3DCharacterAvatar(player, styleObj) {
      const rootGroup = new THREE.Group();
      const bodyGroup = new THREE.Group();
      rootGroup.add(bodyGroup);

      const jacketMat = new THREE.MeshStandardMaterial({
        color: styleObj.shirt,
        roughness: 0.42,
        metalness: 0.06
      });
      const skinMat = new THREE.MeshStandardMaterial({ color: styleObj.skin, roughness: 0.58 });
      const hairMat = new THREE.MeshStandardMaterial({ color: styleObj.hair, roughness: 0.56 });
      const shirtMat = new THREE.MeshStandardMaterial({ color: 0xe9eee5, roughness: 0.48 });
      const accentMat = new THREE.MeshStandardMaterial({ color: styleObj.accent, roughness: 0.32, metalness: 0.3 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x14221d, roughness: 0.38 });
      const eyeMat = new THREE.MeshStandardMaterial({ color: 0xf8f8ed, roughness: 0.28 });
      const pupilMat = new THREE.MeshStandardMaterial({ color: 0x18231e, roughness: 0.2 });

      const addMesh = (geometry, material, position, scale = null) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(position[0], position[1], position[2]);
        if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        bodyGroup.add(mesh);
        return mesh;
      };

      addMesh(new THREE.CylinderGeometry(0.59, 0.8, 1.4, 24), jacketMat, [0, 0.74, 0]);
      addMesh(new THREE.SphereGeometry(0.42, 18, 14), jacketMat, [-0.47, 1.24, 0], [1.12, 0.66, 0.92]);
      addMesh(new THREE.SphereGeometry(0.42, 18, 14), jacketMat, [0.47, 1.24, 0], [1.12, 0.66, 0.92]);

      const collar = addMesh(new THREE.TorusGeometry(0.27, 0.055, 10, 24), accentMat, [0, 1.47, 0]);
      collar.rotation.x = Math.PI / 2;
      addMesh(new THREE.CylinderGeometry(0.16, 0.19, 0.35, 18), skinMat, [0, 1.59, 0]);

      addMesh(new THREE.SphereGeometry(0.43, 24, 18), skinMat, [0, 1.99, 0], [0.97, 1.08, 0.94]);
      const hair = addMesh(
        new THREE.SphereGeometry(0.46, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
        hairMat,
        [0, 2.04, 0]
      );
      hair.rotation.x = -0.12;
      addMesh(new THREE.SphereGeometry(0.2, 14, 10), hairMat, [-0.19, 2.27, -0.28], [1.15, 0.58, 0.78]);

      addMesh(new THREE.SphereGeometry(0.11, 12, 10), skinMat, [-0.405, 1.97, 0], [0.72, 1, 0.82]);
      addMesh(new THREE.SphereGeometry(0.11, 12, 10), skinMat, [0.405, 1.97, 0], [0.72, 1, 0.82]);
      addMesh(new THREE.SphereGeometry(0.075, 12, 10), eyeMat, [-0.15, 2.04, -0.374]);
      addMesh(new THREE.SphereGeometry(0.075, 12, 10), eyeMat, [0.15, 2.04, -0.374]);
      addMesh(new THREE.SphereGeometry(0.038, 10, 8), pupilMat, [-0.15, 2.04, -0.439]);
      addMesh(new THREE.SphereGeometry(0.038, 10, 8), pupilMat, [0.15, 2.04, -0.439]);
      addMesh(new THREE.BoxGeometry(0.14, 0.025, 0.025), hairMat, [-0.15, 2.145, -0.394]);
      addMesh(new THREE.BoxGeometry(0.14, 0.025, 0.025), hairMat, [0.15, 2.145, -0.394]);
      addMesh(new THREE.SphereGeometry(0.055, 10, 8), skinMat, [0, 1.94, -0.442], [0.82, 1.15, 1]);
      addMesh(new THREE.BoxGeometry(0.14, 0.022, 0.025), darkMat, [0, 1.82, -0.424]);

      addMesh(new THREE.BoxGeometry(0.32, 0.76, 0.05), shirtMat, [0, 1.02, -0.594]);
      addMesh(new THREE.BoxGeometry(0.105, 0.5, 0.065), darkMat, [0, 1.03, -0.632]);
      addMesh(new THREE.SphereGeometry(0.075, 12, 10), accentMat, [0, 1.3, -0.65], [1, 0.72, 0.5]);
      [0.9, 1.08, 1.23].forEach(y => {
        addMesh(new THREE.SphereGeometry(0.035, 8, 8), accentMat, [0.11, y, -0.633]);
      });
      addMesh(new THREE.BoxGeometry(0.15, 0.18, 0.025), shirtMat, [-0.3, 1.05, -0.58]);
      addMesh(new THREE.SphereGeometry(0.025, 8, 8), accentMat, [-0.22, 1.07, -0.606]);

      const sleeveGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.65, 14);
      const leftSleeve = addMesh(sleeveGeo, jacketMat, [-0.57, 0.93, -0.17]);
      leftSleeve.rotation.z = -0.17;
      leftSleeve.rotation.x = -0.26;
      const rightSleeve = addMesh(sleeveGeo, jacketMat, [0.57, 0.93, -0.17]);
      rightSleeve.rotation.z = 0.17;
      rightSleeve.rotation.x = -0.26;

      const handGeo = new THREE.SphereGeometry(0.15, 14, 12);
      addMesh(handGeo, skinMat, [-0.55, 1.25, -0.75]);
      addMesh(handGeo, skinMat, [0.55, 1.25, -0.75]);

      const ringGeo = new THREE.RingGeometry(1.18, 1.38, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x72e0af,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const spotlightRing = new THREE.Mesh(ringGeo, ringMat);
      spotlightRing.rotation.x = -Math.PI / 2;
      spotlightRing.position.y = 0.03;
      rootGroup.add(spotlightRing);

      return { rootGroup, bodyGroup, spotlightRing };
    }

    /**
     * Builds/updates all 3D avatars and 3D held card fans.
     * Human's 3D cards are large, crisp, face-up toward the camera, and directly pickable via raycast!
     */
    function disposeSceneObject(root) {
      const geometries = new Set();
      const materials = new Set();
      root.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (Array.isArray(object.material)) {
          object.material.forEach(material => materials.add(material));
        } else if (object.material) {
          materials.add(object.material);
        }
      });
      geometries.forEach(geometry => {
        if (!threeState.sharedCardGeometries.has(geometry)) geometry.dispose();
      });
      materials.forEach(material => material.dispose());
    }

    function sync3DSeatsAndHands() {
      if (!threeState.scene) return;

      Object.values(threeState.seatActors).forEach(actor => {
        threeState.scene.remove(actor.rootGroup);
        threeState.scene.remove(actor.handGroup);
        disposeSceneObject(actor.rootGroup);
        disposeSceneObject(actor.handGroup);
      });
      threeState.seatActors = {};
      threeState.humanPickableMeshes = [];
      threeState.keyboardCardIndex = 0;

      const activeSeatIds = new Set(state.players.map(player => `seat-tag-${player.id}`));
      const labelLayer = document.getElementById('projectedSeatLabelsLayer');
      labelLayer.querySelectorAll('.floating-seat-tag').forEach(tag => {
        if (!activeSeatIds.has(tag.id)) tag.remove();
      });

      const total = state.players.length;
      state.players.forEach((p, idx) => {
        const transform = getSeat3DTransform(idx, total);
        const styleObj = AVATAR_STYLES[idx % AVATAR_STYLES.length];
        const avatar = create3DCharacterAvatar(p, styleObj);
        avatar.rootGroup.position.copy(transform.seatPos);
        avatar.rootGroup.rotation.y = p.isHuman ? 0 : transform.rotY + Math.PI;
        threeState.scene.add(avatar.rootGroup);

        const handGroup = new THREE.Group();
        handGroup.position.copy(transform.handPos);
        handGroup.rotation.y = transform.rotY;
        handGroup.visible = !state.isDealing;

        const isActiveTurn = state.currentTurnIndex === idx && !state.isRoundOver && p.finishRank === null;
        const cardMeshes = [];

        if (p.isHuman) {
          // HUMAN ("Saya") 3D HAND: Full face-up crisp cards held in front of player's 3D avatar
          const count = p.hand.length;
          p.hand.forEach((card, i) => {
            const norm = count <= 1 ? 0 : (i / (count - 1)) - 0.5;
            const cardMesh = create3DCardMesh(card, true, false, true);
            cardMesh.userData = {
              ...cardMesh.userData,
              cardId: card.id,
              index: i,
              norm,
              totalCount: count
            };
            // Initial placement (continuously animated between Open & Closed states in animateThreeLoop)
            cardMesh.position.set(norm * 3.8, 0, i * 0.025);
            cardMesh.rotation.x = Math.PI * 0.34;
            handGroup.add(cardMesh);
            cardMeshes.push(cardMesh);
            threeState.humanPickableMeshes.push(cardMesh);
          });
        } else {
          // AI OPPONENT 3D HAND: Face-down fan held by AI 3D character
          const count = Math.min(p.hand.length, 14);
          const fanAngleTotal = Math.min(0.7, count * 0.05);
          const fanHalfSpread = Math.min(3.15, count * 0.225);
          const cardScale = THREE.MathUtils.lerp(0.94, 0.84, Math.max(0, (count - 1) / 13));
          for (let i = 0; i < count; i++) {
            const card = p.hand[i];
            const cardMesh = create3DCardMesh(
              state.revealAIHands ? card : null,
              state.revealAIHands,
              isActiveTurn,
              false
            );
            const norm = count <= 1 ? 0 : (i / (count - 1)) - 0.5;
            const cardAngle = norm * fanAngleTotal;
            const baseY = i * 0.005 + (isActiveTurn ? 0.16 : 0);

            cardMesh.position.set(
              norm * fanHalfSpread,
              baseY,
              (1 - Math.abs(norm)) * 0.3
            );
            cardMesh.scale.setScalar(cardScale);
            cardMesh.rotation.x = -Math.PI * 0.44;
            cardMesh.rotation.z = cardAngle;
            cardMesh.userData = { ...cardMesh.userData, baseY, index: i, norm, cardId: card.id };
            handGroup.add(cardMesh);
            cardMeshes.push(cardMesh);
          }
        }

        threeState.scene.add(handGroup);

        threeState.seatActors[p.id] = {
          rootGroup: avatar.rootGroup,
          bodyGroup: avatar.bodyGroup,
          spotlightRing: avatar.spotlightRing,
          handGroup,
          cardMeshes,
          seatPos: transform.seatPos,
          handPos: transform.handPos
        };
      });

      if (state.players[0]) {
        updateHuman3DCardHighlights();
      }
    }

    function updateAIHandFaces() {
      state.players.forEach(player => {
        if (player.isHuman) return;
        const actor = threeState.seatActors[player.id];
        if (!actor) return;

        actor.cardMeshes.forEach((mesh, index) => {
          const card = player.hand[index];
          const material = mesh.userData.faceMaterial;
          if (!card || !material) return;
          material.map = state.revealAIHands ? getCardFaceTexture(card) : getCardBackTexture();
          material.needsUpdate = true;
        });
      });
    }

    /**
     * Updates emissive glow & border colors on human's 3D cards (Golden = Selected, Green = Legal Counter, Dim = Unplayable)
     */
    function updateHuman3DCardHighlights() {
      const human = state.players[0];
      if (!human) return;
      const actor = threeState.seatActors[human.id];
      if (!actor) return;

      const isMyTurn = state.currentTurnIndex === 0 && !state.isRoundOver && human.finishRank === null;
      const hasTarget = state.tableCombo !== null || state.phase === 'OPENING_THREES';

      const playableIds = new Set();
      if (isMyTurn) {
        state.cachedLegalMoves.forEach(m => m.cards.forEach(c => playableIds.add(c.id)));
      }

      actor.cardMeshes.forEach(mesh => {
        const cid = mesh.userData.cardId;
        const isSelected = state.selectedCardIds.has(cid);
        const isPlayable = isMyTurn && playableIds.has(cid);
        const isDimmed = isMyTurn && hasTarget && !playableIds.has(cid);
        const isHovered = isMyTurn && threeState.hoveredCardId === cid && !isSelected;

        const sideMat = mesh.userData.sideMaterial;
        const faceMat = mesh.userData.faceMaterial;
        const highlightFrame = mesh.userData.highlightFrame;
        if (highlightFrame) {
          highlightFrame.visible = isSelected || isPlayable || isHovered;
          highlightFrame.userData.highlightLevel = isSelected ? 2 : isPlayable ? 1 : 0.5;
          if (highlightFrame.visible) {
            highlightFrame.userData.material.color.setHex(
              isSelected ? 0xd9a749 : isPlayable ? 0x20a77a : 0x56aab8
            );
            highlightFrame.scale.setScalar(isSelected ? 1.035 : 1);
          }
        }

        if (isSelected) {
          sideMat.color.setHex(0xfbbf24);
          sideMat.emissive.setHex(0xf59e0b);
          sideMat.emissiveIntensity = 0.85;
          faceMat.emissive.setHex(0xf59e0b);
          faceMat.emissiveIntensity = 0.08;
          faceMat.color.setHex(0xffffff);
        } else if (isPlayable) {
          sideMat.color.setHex(0x268b6b);
          sideMat.emissive.setHex(0x147457);
          sideMat.emissiveIntensity = 0.55;
          faceMat.emissive.setHex(0x000000);
          faceMat.emissiveIntensity = 0;
          faceMat.color.setHex(0xf2f5f2);
        } else if (isDimmed) {
          sideMat.color.setHex(0x64748b);
          sideMat.emissive.setHex(0x000000);
          sideMat.emissiveIntensity = 0;
          faceMat.emissive.setHex(0x000000);
          faceMat.emissiveIntensity = 0;
          faceMat.color.setHex(0x8290a4);
        } else {
          sideMat.color.setHex(isMyTurn ? 0xa6e7c9 : 0x344154);
          sideMat.emissive.setHex(0x000000);
          sideMat.emissiveIntensity = 0;
          faceMat.emissive.setHex(0x000000);
          faceMat.emissiveIntensity = 0;
          faceMat.color.setHex(isMyTurn ? 0xffffff : 0x505d6e);
        }
      });
    }

    /**
     * Ultra-crisp high-DPI procedural canvas texture for 3D card faces
     */
    function getCardFaceTexture(card) {
      const key = card.isJoker ? 'JOKER_HD' : `${card.rank}_${card.suit}_HD`;
      if (threeState.textureCache[key]) return threeState.textureCache[key];

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 736;
      const ctx = canvas.getContext('2d');

      roundRectPath(ctx, 8, 8, 496, 720, 44);
      if (card.isJoker) {
        const grad = ctx.createLinearGradient(0, 0, 512, 736);
        grad.addColorStop(0, '#2e1065');
        grad.addColorStop(0.5, '#5b21b6');
        grad.addColorStop(1, '#1e1b4b');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#fbbf24';
        ctx.stroke();

        ctx.fillStyle = '#fde68a';
        ctx.font = '900 66px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('JKR', 36, 94);

        ctx.font = '210px serif';
        ctx.textAlign = 'center';
        ctx.fillText('🎭', 256, 435);

        ctx.font = '900 58px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('JOKER', 256, 635);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 512, 736);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(1, '#f1f5f9');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 12;
        ctx.strokeStyle = '#cbd5e1';
        ctx.stroke();

        const suitObj = getSuitObj(card.suit);
        const isRed = card.suit === 'H' || card.suit === 'D';
        ctx.fillStyle = isRed ? '#e11d48' : '#0f172a';

        // Top-left large corner rank & suit for unmistakable readability in 3D fan
        ctx.font = '900 94px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(card.rank, 78, 112);
        ctx.font = '82px serif';
        ctx.fillText(suitObj.symbol, 78, 194);

        // Center large suit pip
        ctx.font = '224px serif';
        ctx.fillText(suitObj.symbol, 256, 450);

        // Bottom-right inverted corner
        ctx.save();
        ctx.translate(434, 624);
        ctx.rotate(Math.PI);
        ctx.font = '900 94px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(card.rank, 0, 0);
        ctx.font = '82px serif';
        ctx.fillText(suitObj.symbol, 0, 82);
        ctx.restore();
      }

      const texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      texture.anisotropy = 8;
      threeState.textureCache[key] = texture;
      return texture;
    }

    function getCardBackTexture() {
      if (threeState.textureCache['BACK']) return threeState.textureCache['BACK'];
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 368;
      const ctx = canvas.getContext('2d');

      roundRectPath(ctx, 4, 4, 248, 360, 24);
      ctx.fillStyle = '#0f766e';
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#f8fafc';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 3;
      for (let i = -200; i < 450; i += 24) {
        ctx.beginPath();
        ctx.moveTo(i, 16);
        ctx.lineTo(i + 200, 352);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(i + 200, 16);
        ctx.lineTo(i, 352);
        ctx.stroke();
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.encoding = THREE.sRGBEncoding;
      threeState.textureCache['BACK'] = tex;
      return tex;
    }

    function roundRectPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function createRoundedCardShape(width, height, radius) {
      const shape = new THREE.Shape();
      const halfWidth = width / 2;
      const halfHeight = height / 2;

      shape.moveTo(-halfWidth + radius, -halfHeight);
      shape.lineTo(halfWidth - radius, -halfHeight);
      shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
      shape.lineTo(halfWidth, halfHeight - radius);
      shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
      shape.lineTo(-halfWidth + radius, halfHeight);
      shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
      shape.lineTo(-halfWidth, -halfHeight + radius);
      shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);
      return shape;
    }

    function getRoundedCardGeometry(width, height, thickness) {
      const key = `${width}:${height}:${thickness}`;
      if (threeState.cardGeometryCache[key]) return threeState.cardGeometryCache[key];

      const shape = createRoundedCardShape(width, height, Math.min(width, height) * 0.09);
      const body = new THREE.ExtrudeGeometry(shape, {
        depth: thickness,
        bevelEnabled: false,
        curveSegments: 8
      });
      body.rotateX(-Math.PI / 2);
      body.translate(0, -thickness / 2, 0);

      const face = new THREE.ShapeGeometry(shape, 8);
      const positions = face.attributes.position;
      const uvs = new Float32Array(positions.count * 2);
      for (let i = 0; i < positions.count; i++) {
        uvs[i * 2] = (positions.getX(i) + width / 2) / width;
        uvs[i * 2 + 1] = (positions.getY(i) + height / 2) / height;
      }
      face.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      threeState.sharedCardGeometries.add(body);
      threeState.sharedCardGeometries.add(face);
      threeState.cardGeometryCache[key] = { body, face };
      return threeState.cardGeometryCache[key];
    }

    function getCardFrameGeometry(width, height, depth) {
      const key = `${width}:${height}:${depth}`;
      if (!threeState.frameGeometryCache[key]) {
        const geometry = new THREE.BoxGeometry(width, height, depth);
        threeState.frameGeometryCache[key] = geometry;
        threeState.sharedCardGeometries.add(geometry);
      }
      return threeState.frameGeometryCache[key];
    }

    function create3DCardMesh(card, faceUp = true, isHighlighted = false, isHumanHandCard = false, isTableCard = false) {
      const w = isHumanHandCard ? 0.82 : 1.12;
      const h = isHumanHandCard ? 1.18 : 1.60;
      const thickness = 0.026;
      const geometry = getRoundedCardGeometry(w, h, thickness);
      const sideMat = new THREE.MeshStandardMaterial({
        color: isHighlighted ? 0x34d399 : 0xe2e8f0,
        emissive: isHighlighted ? 0x10b981 : 0x000000,
        emissiveIntensity: isHighlighted ? 0.85 : 0,
        roughness: 0.35
      });
      const mesh = new THREE.Mesh(geometry.body, [sideMat, sideMat]);

      const createFace = (material, rotationX, y) => {
        const face = new THREE.Mesh(geometry.face, material);
        face.rotation.x = rotationX;
        face.position.y = y;
        mesh.add(face);
      };

      const topMat = isTableCard
        ? new THREE.MeshBasicMaterial({
            map: faceUp ? getCardFaceTexture(card) : getCardBackTexture(),
            toneMapped: false
          })
        : new THREE.MeshStandardMaterial({
            map: faceUp ? getCardFaceTexture(card) : getCardBackTexture(),
            emissive: isHighlighted ? 0x059669 : 0x000000,
            emissiveIntensity: isHighlighted ? 0.35 : 0,
            roughness: 0.32
          });
      const botMat = new THREE.MeshStandardMaterial({
        map: getCardBackTexture(),
        roughness: 0.4
      });
      mesh.userData.sideMaterial = sideMat;
      mesh.userData.faceMaterial = topMat;
      createFace(topMat, -Math.PI / 2, thickness / 2 + 0.0005);
      createFace(botMat, Math.PI / 2, -thickness / 2 - 0.0005);
      if (isHumanHandCard) {
        const frameGroup = new THREE.Group();
        const border = 0.045;
        const barDepth = 0.006;
        const frameMaterial = new THREE.MeshBasicMaterial({
          color: 0x20a77a,
          transparent: true,
          opacity: 0.72,
          depthTest: false,
          depthWrite: false,
          toneMapped: false
        });
        const addFrameBar = (width, height, depth, x, z) => {
          const bar = new THREE.Mesh(getCardFrameGeometry(width, height, depth), frameMaterial);
          bar.position.set(x, 0, z);
          bar.renderOrder = 20;
          frameGroup.add(bar);
        };

        addFrameBar(w + border * 2, barDepth, border, 0, -(h / 2 + border / 2));
        addFrameBar(w + border * 2, barDepth, border, 0, h / 2 + border / 2);
        addFrameBar(border, barDepth, h, -(w / 2 + border / 2), 0);
        addFrameBar(border, barDepth, h, w / 2 + border / 2, 0);
        frameGroup.position.y = 0.016;
        frameGroup.visible = false;
        frameGroup.userData.material = frameMaterial;
        mesh.add(frameGroup);
        mesh.userData.highlightFrame = frameGroup;
      }
      mesh.castShadow = !isHumanHandCard;
      mesh.receiveShadow = !isHumanHandCard;
      return mesh;
    }

    function throwCardsTo3DTable(playerIndex, cards) {
      if (!threeState.scene) return;

      archive3DTablePile();

      const transform = getSeat3DTransform(playerIndex, state.players.length);
      const count = cards.length;
      const maxRowWidth = 8.4;
      const cardScale = Math.min(1.18, maxRowWidth / (count * 1.12 + Math.max(0, count - 1) * 0.12));
      const cardWidth = 1.12 * cardScale;
      const cardStep = count > 1 ? Math.min(1.75, (maxRowWidth - cardWidth) / (count - 1)) : 0;

      cards.forEach((card, i) => {
        const mesh = create3DCardMesh(card, true, false, false, true);
        mesh.scale.setScalar(cardScale);
        mesh.position.copy(transform.handPos);
        mesh.rotation.set(-0.3, transform.rotY, 0);
        threeState.scene.add(mesh);
        threeState.tablePileMeshes.push(mesh);

        const offsetX = (i - (count - 1) / 2) * cardStep;
        const targetPos = new THREE.Vector3(offsetX, 0.04 + i * 0.006, -0.35);
        const targetRotY = 0;

        threeState.flyingCards.push({
          mesh,
          startPos: transform.handPos.clone(),
          targetPos,
          startRotY: transform.rotY,
          targetRotY,
          progress: 0,
          delay: i * 0.06
        });
      });
    }

    function archive3DTablePile() {
      if (!threeState.scene || threeState.tablePileMeshes.length === 0) return;

      const previousCards = threeState.tablePileMeshes.splice(0);
      const previousCardSet = new Set(previousCards);
      threeState.flyingCards = threeState.flyingCards.filter(flight => !previousCardSet.has(flight.mesh));

      previousCards.forEach((mesh, i) => {
        const pileIndex = threeState.dummyPileMeshes.length;
        const offsetX = ((pileIndex % 5) - 2) * 0.065;
        const offsetZ = ((pileIndex % 3) - 1) * 0.025;
        const targetPos = new THREE.Vector3(
          -2.2 + offsetX,
          0.045 + pileIndex * 0.012,
          -2.05 + offsetZ
        );
        threeState.dummyPileMeshes.push(mesh);
        threeState.flyingCards.push({
          mesh,
          kind: 'stack',
          startPos: mesh.position.clone(),
          targetPos,
          startRotX: mesh.rotation.x,
          startRotY: mesh.rotation.y,
          startRotZ: mesh.rotation.z,
          targetRotX: 0,
          targetRotY: ((pileIndex % 5) - 2) * 0.025,
          targetRotZ: ((pileIndex % 3) - 1) * 0.01,
          startScale: mesh.scale.x,
          targetScale: 0.56,
          progress: 0,
          delay: i * 0.045
        });
      });
    }

    function clear3DTablePile() {
      if (!threeState.scene) return;
      const allPileMeshes = [...threeState.tablePileMeshes, ...threeState.dummyPileMeshes];
      const pileMeshSet = new Set(allPileMeshes);
      allPileMeshes.forEach(mesh => {
        threeState.scene.remove(mesh);
        disposeSceneObject(mesh);
      });
      threeState.flyingCards = threeState.flyingCards.filter(flight => !pileMeshSet.has(flight.mesh));
      threeState.tablePileMeshes = [];
      threeState.dummyPileMeshes = [];
    }

    function clear3DDealAnimation() {
      const dealMeshes = [...threeState.dealCardMeshes, ...threeState.dealDeckMeshes];
      const dealMeshSet = new Set(dealMeshes);
      threeState.flyingCards = threeState.flyingCards.filter(flight => !dealMeshSet.has(flight.mesh));
      dealMeshes.forEach(mesh => {
        if (threeState.scene) threeState.scene.remove(mesh);
        disposeSceneObject(mesh);
      });
      threeState.dealCardMeshes = [];
      threeState.dealDeckMeshes = [];
      threeState.dealFadeStart = 0;
      Object.values(threeState.seatActors).forEach(actor => {
        actor.handGroup.visible = true;
      });
    }

    function start3DCardDeal() {
      if (!threeState.scene || state.players.length === 0) {
        throw new Error('Cannot deal cards without an initialized 3D table and players.');
      }

      const totalCards = state.players.reduce((total, player) => total + player.hand.length, 0);
      const duration = threeState.reducedMotion ? 1200 : MATCH_DEAL_DURATION_MS;
      const delayStep = totalCards > 1 ? (duration - 650) / (totalCards - 1) : 0;
      const deckPosition = new THREE.Vector3(0, 0.12, -0.25);
      const deckSize = 4;

      for (let i = 0; i < deckSize; i++) {
        const deckCard = create3DCardMesh(null, false, false, false, true);
        deckCard.scale.setScalar(0.48);
        deckCard.position.set(deckPosition.x, deckPosition.y + i * 0.014, deckPosition.z);
        deckCard.rotation.set(0, (i % 2 ? 1 : -1) * 0.018, 0);
        deckCard.castShadow = false;
        deckCard.receiveShadow = false;
        threeState.scene.add(deckCard);
        threeState.dealDeckMeshes.push(deckCard);
      }

      const cardsRemaining = state.players.map(player => player.hand.length);
      const dealtCounts = state.players.map(() => 0);
      const dealStartSeat = cryptoRandomInt(state.players.length);
      let dealIndex = 0;

      while (cardsRemaining.some(count => count > 0)) {
        state.players.forEach((player, offset) => {
          const playerIndex = (dealStartSeat + offset) % state.players.length;
          if (cardsRemaining[playerIndex] <= 0) return;

          const transform = getSeat3DTransform(playerIndex, state.players.length);
          const cardIndex = dealtCounts[playerIndex];
          const handCount = player.hand.length;
          const norm = handCount <= 1 ? 0 : (cardIndex / (handCount - 1)) - 0.5;
          const spread = Math.min(2.7, Math.max(0.9, (handCount - 1) * 0.18));
          const targetPos = new THREE.Vector3(
            transform.handPos.x + norm * spread * Math.cos(transform.rotY),
            0.035 + (cardIndex % 3) * 0.002,
            transform.handPos.z - norm * spread * Math.sin(transform.rotY)
          );
          const mesh = create3DCardMesh(null, false, false, false, true);
          const scale = 0.46;
          const startPos = deckPosition.clone();
          startPos.x += ((dealIndex % 3) - 1) * 0.018;
          startPos.y += (dealIndex % deckSize) * 0.012;
          mesh.position.copy(startPos);
          mesh.scale.setScalar(scale);
          mesh.rotation.set(-0.2, transform.rotY + ((dealIndex % 5) - 2) * 0.04, ((dealIndex % 3) - 1) * 0.025);
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.userData.dealScale = scale;
          threeState.scene.add(mesh);
          threeState.dealCardMeshes.push(mesh);
          threeState.flyingCards.push({
            mesh,
            kind: 'deal',
            startPos,
            targetPos,
            startRotX: mesh.rotation.x,
            startRotY: mesh.rotation.y,
            startRotZ: mesh.rotation.z,
            targetRotX: 0,
            targetRotY: transform.rotY,
            targetRotZ: 0,
            startScale: scale,
            targetScale: scale,
            progress: 0,
            delay: dealIndex * delayStep / 1000
          });

          cardsRemaining[playerIndex] -= 1;
          dealtCounts[playerIndex] += 1;
          dealIndex += 1;
        });
      }

      threeState.dealFadeStart = performance.now() + duration - 280;
      state.isDealing = true;
      state.isTransitioning = true;
      renderAll();

      state.dealTimer = setTimeout(() => {
        state.dealTimer = null;
        clear3DDealAnimation();
        state.isDealing = false;
        state.isTransitioning = false;
        renderAll();
        scheduleNextTurnIfAI();
        if (threeState.renderer) threeState.renderer.domElement.focus();
      }, duration);
    }

    function trigger3DEffectBurst(type = 'BOM') {
      if (!threeState.scene) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      const effect = {
        BOM: { color: 0xf43f5e, count: 76, size: 0.14, shake: 0.075, duration: 1.05, particleDuration: 1.65, speedMin: 0.5, speedMax: 2.5, liftMin: 0.8, liftMax: 2.4, gravity: 3.4, spin: 3.8 },
        POKER_STOP: { color: 0x38bdf8, count: 60, size: 0.12, shake: 0.045, duration: 0.9, particleDuration: 1.45, speedMin: 0.35, speedMax: 1.9, liftMin: 0.7, liftMax: 1.8, gravity: 2.8, spin: 3.2 },
        JOKER: { color: 0xa855f7, count: 62, size: 0.13, shake: 0.055, duration: 0.95, particleDuration: 1.55, speedMin: 0.4, speedMax: 2.1, liftMin: 0.9, liftMax: 2.1, gravity: 3.1, spin: 3.5 },
        COMBO: { color: 0xf0c77b, count: 18, size: 0.09, shake: 0.055, duration: 0.24 },
        WIN: { color: 0x7ce0b4, count: 32, size: 0.13, shake: 0.12, duration: 0.38 }
      }[type] || { color: 0xf0c77b, count: 18, size: 0.09, shake: 0.055, duration: 0.24 };
      triggerCameraShake(effect.shake, effect.duration);

      const geo = new THREE.OctahedronGeometry(effect.size, 0);
      const material = new THREE.MeshBasicMaterial({
        color: effect.color,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.InstancedMesh(geo, material, effect.count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const burst = {
        mesh,
        geometry: geo,
        material,
        particles: [],
        dummy: new THREE.Object3D(),
        lifeDecay: 1 / (effect.particleDuration || 0.8),
        gravity: effect.gravity || 9.8,
        spin: effect.spin || 5
      };
      for (let i = 0; i < effect.count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speedMin = effect.speedMin || 1.8;
        const speedMax = effect.speedMax || 5.6;
        const liftMin = effect.liftMin || 2.5;
        const liftMax = effect.liftMax || 6.0;
        const speed = speedMin + Math.random() * (speedMax - speedMin);
        const particle = {
          position: new THREE.Vector3(0, 0.35, -0.1),
          rotation: new THREE.Vector3(),
          velocity: new THREE.Vector3(
            Math.cos(angle) * speed,
            liftMin + Math.random() * (liftMax - liftMin),
            Math.sin(angle) * speed
          ),
          life: 1.0,
        };
        burst.particles.push(particle);
        burst.dummy.position.copy(particle.position);
        burst.dummy.scale.setScalar(1);
        burst.dummy.updateMatrix();
        mesh.setMatrixAt(i, burst.dummy.matrix);
      }
      threeState.scene.add(mesh);
      threeState.particles.push(burst);
    }

    /**
     * Project 3D character head positions onto 2D screen for Floating Name, Thinking, & Juara Crown Tags
     */
    function updateProjectedSeatLabels() {
      const layer = document.getElementById('projectedSeatLabelsLayer');
      if (!layer || !threeState.camera || state.players.length === 0) return;

      const widthHalf = window.innerWidth / 2;
      const heightHalf = window.innerHeight / 2;

      state.players.forEach((p, idx) => {
        if (p.isHuman) {
          const humanTag = document.getElementById(`seat-tag-${p.id}`);
          if (humanTag) humanTag.remove();
          return;
        }

        const actor = threeState.seatActors[p.id];
        if (!actor) return;

        let tagEl = document.getElementById(`seat-tag-${p.id}`);
        if (!tagEl) {
          tagEl = document.createElement('div');
          tagEl.id = `seat-tag-${p.id}`;
          tagEl.className = 'floating-seat-tag';
          layer.appendChild(tagEl);
        }

        const anchorOffset = new THREE.Vector3(0, 2.65, 0);
        const worldAnchor = actor.seatPos.clone().add(anchorOffset);
        const projected = worldAnchor.project(threeState.camera);

        if (projected.z > 1) {
          tagEl.style.opacity = '0';
          return;
        }

        const x = (projected.x * widthHalf) + widthHalf;
        const y = -(projected.y * heightHalf) + heightHalf;

        const isTurn = state.currentTurnIndex === idx && !state.isRoundOver && p.finishRank === null;
        const isThinking = isTurn && !p.isHuman && state.aiThinking;
        const renderKey = [
          p.name,
          p.avatar,
          p.hand.length,
          p.forcedLastCardLoss,
          p.finishRank,
          p.statusText,
          isTurn,
          isThinking ? state.aiThinkSecondsLeft : ''
        ].join('|');

        if (tagEl.dataset.renderKey !== renderKey) {
          tagEl.dataset.renderKey = renderKey;
          let statusChip = '';
          if (p.forcedLastCardLoss) {
            statusChip = `<span class="seat-status-chip px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/60 text-rose-200 text-[10px] font-extrabold">❌ Kalah</span>`;
          } else if (p.finishRank !== null) {
            const rankIcon = p.finishRank === 1 ? '👑' : p.finishRank === 2 ? '🥈' : '🥉';
            statusChip = `<span class="seat-status-chip px-2 py-0.5 rounded-full bg-amber-500/30 border border-amber-400 text-amber-200 text-[10px] font-extrabold">${rankIcon} Juara ${p.finishRank}</span>`;
          } else if (isThinking) {
            statusChip = `<span class="seat-status-chip inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-200 text-[10px] font-extrabold">
               <span>Berpikir (${state.aiThinkSecondsLeft}s)</span>
               <span class="thinking-dot w-1 h-1 rounded-full bg-amber-300 inline-block"></span>
               <span class="thinking-dot w-1 h-1 rounded-full bg-amber-300 inline-block"></span>
             </span>`;
          } else if (p.statusText) {
            statusChip = `<span class="seat-status-chip px-2 py-0.5 rounded-full text-[10px] font-bold ${
              p.statusText === 'Pass' || p.statusText === 'Tidak ada 3'
                ? 'bg-slate-800/90 text-slate-400'
                : 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
            }">${p.statusText}</span>`;
          }

          const cardCountBadge = p.finishRank !== null
            ? ''
            : `<span class="px-1.5 py-0.2 rounded-full bg-slate-800 text-emerald-300 text-[10px] font-bold">${p.hand.length}🃏</span>`;

          tagEl.innerHTML = `
            <div class="px-2.5 py-1 rounded-full bg-slate-950/75 border ${
              p.finishRank !== null
                ? 'border-amber-400/80 shadow-lg shadow-amber-950/50'
                : isTurn
                  ? 'border-emerald-400 active-turn-ring shadow-lg shadow-emerald-950/60'
                  : 'border-slate-700/80'
            } backdrop-blur-md flex items-center gap-1.5">
              <span class="text-sm">${p.avatar}</span>
              <span class="text-xs font-extrabold text-white">${p.isHuman ? 'Saya' : p.name}</span>
              ${cardCountBadge}
              ${statusChip}
            </div>
          `;
        }

        tagEl.classList.toggle('is-turn', isTurn);
        const tagWidth = Math.min(tagEl.offsetWidth, window.innerWidth - 16);
        const tagHeight = tagEl.offsetHeight;
        const minX = tagWidth / 2 + 8;
        const maxX = window.innerWidth - tagWidth / 2 - 8;
        const minY = window.innerWidth <= 760 ? 88 : 54;
        const maxY = Math.max(minY, window.innerHeight - Math.max(135, tagHeight));
        const clampedX = Math.max(minX, Math.min(maxX, x));
        const clampedY = Math.max(minY, Math.min(maxY, y));

        tagEl.style.left = `${clampedX}px`;
        tagEl.style.top = `${clampedY}px`;
        tagEl.style.opacity = '1';
      });
    }

    function animateThreeLoop() {
      requestAnimationFrame(animateThreeLoop);
      const timestamp = performance.now();
      const dt = threeState.lastFrameTime
        ? Math.min((timestamp - threeState.lastFrameTime) / 1000, 0.05)
        : 1 / 60;
      const now = timestamp * 0.001;
      threeState.lastFrameTime = timestamp;
      const smooth10 = 1 - Math.pow(0.9, dt * 60);
      const smooth12 = 1 - Math.pow(0.88, dt * 60);
      const smooth15 = 1 - Math.pow(0.85, dt * 60);
      const smooth18 = 1 - Math.pow(0.82, dt * 60);
      const smooth22 = 1 - Math.pow(0.78, dt * 60);

      if (threeState.cameraCinematic) {
        threeState.cameraCinematic.elapsed = Math.min(
          threeState.cameraCinematic.duration,
          threeState.cameraCinematic.elapsed + dt
        );
        updateCameraOrbit();
        if (threeState.cameraCinematic.elapsed >= threeState.cameraCinematic.duration) {
          threeState.cameraCinematic = null;
          updateCameraOrbit();
        }
      }

      if (threeState.cameraShakeRemaining > 0) {
        threeState.cameraShakeRemaining = Math.max(0, threeState.cameraShakeRemaining - dt);
        const envelope = threeState.cameraShakeRemaining / threeState.cameraShakeDuration;
        const amount = threeState.cameraShakeStrength * envelope;
        threeState.cameraShakeOffset.set(
          Math.sin(now * 57) * amount,
          Math.cos(now * 71) * amount * 0.62,
          Math.sin(now * 43) * amount * 0.35
        );
        updateCameraOrbit();
      } else if (threeState.cameraShakeOffset.lengthSq() > 0) {
        threeState.cameraShakeOffset.set(0, 0, 0);
        threeState.cameraShakeDuration = 0;
        threeState.cameraShakeStrength = 0;
        updateCameraOrbit();
      }

      // Update flying card arcs
      for (let i = threeState.flyingCards.length - 1; i >= 0; i--) {
        const fc = threeState.flyingCards[i];
        if (fc.delay > 0) {
          fc.delay -= dt;
          continue;
        }
        const isStacking = fc.kind === 'stack';
        const isDealingCard = fc.kind === 'deal';
        fc.progress = Math.min(1, fc.progress + dt * (isStacking ? 4.2 : isDealingCard ? 3.6 : 3.0));
        const t = 1 - Math.pow(1 - fc.progress, 3);
        fc.mesh.position.lerpVectors(fc.startPos, fc.targetPos, t);
        if (isStacking) {
          fc.mesh.position.y += Math.sin(fc.progress * Math.PI) * 0.28;
          fc.mesh.rotation.x = THREE.MathUtils.lerp(fc.startRotX, fc.targetRotX, t);
          fc.mesh.rotation.y = THREE.MathUtils.lerp(fc.startRotY, fc.targetRotY, t);
          fc.mesh.rotation.z = THREE.MathUtils.lerp(fc.startRotZ, fc.targetRotZ, t);
          fc.mesh.scale.setScalar(THREE.MathUtils.lerp(fc.startScale, fc.targetScale, t));
        } else if (isDealingCard) {
          fc.mesh.position.y += Math.sin(fc.progress * Math.PI) * 0.72;
          fc.mesh.rotation.x = THREE.MathUtils.lerp(fc.startRotX, fc.targetRotX, t);
          fc.mesh.rotation.y = THREE.MathUtils.lerp(fc.startRotY, fc.targetRotY, t);
          fc.mesh.rotation.z = THREE.MathUtils.lerp(fc.startRotZ, fc.targetRotZ, t);
          fc.mesh.scale.setScalar(THREE.MathUtils.lerp(fc.startScale, fc.targetScale, t));
        } else {
          fc.mesh.position.y += Math.sin(fc.progress * Math.PI) * 1.9;
          fc.mesh.rotation.x = THREE.MathUtils.lerp(-0.35, 0, t);
          fc.mesh.rotation.y = THREE.MathUtils.lerp(fc.startRotY, fc.targetRotY, t);
        }

        if (fc.progress >= 1) {
          fc.mesh.position.copy(fc.targetPos);
          fc.mesh.rotation.set(fc.targetRotX || 0, fc.targetRotY, fc.targetRotZ || 0);
          if (isStacking) fc.mesh.scale.setScalar(fc.targetScale);
          threeState.flyingCards.splice(i, 1);
        }
      }

      if (threeState.dealFadeStart > 0 && timestamp >= threeState.dealFadeStart) {
        const fadeDuration = threeState.reducedMotion ? 120 : 280;
        const fadeProgress = THREE.MathUtils.clamp(
          (timestamp - threeState.dealFadeStart) / fadeDuration,
          0,
          1
        );
        threeState.dealCardMeshes.forEach(mesh => {
          mesh.scale.setScalar((mesh.userData.dealScale || 0.46) * (1 - fadeProgress));
        });
        threeState.dealDeckMeshes.forEach(mesh => {
          mesh.scale.setScalar(0.48 * (1 - fadeProgress));
        });
        if (fadeProgress >= 1) clear3DDealAnimation();
      }

      // Draw each burst as one instanced mesh instead of one draw call per particle.
      for (let i = threeState.particles.length - 1; i >= 0; i--) {
        const burst = threeState.particles[i];
        let remaining = 0;
        burst.particles.forEach((particle, particleIndex) => {
          particle.life = Math.max(0, particle.life - dt * burst.lifeDecay);
          if (particle.life > 0) {
            particle.velocity.y -= burst.gravity * dt;
            particle.position.addScaledVector(particle.velocity, dt);
            particle.rotation.x += burst.spin * dt;
            particle.rotation.y += burst.spin * dt;
            remaining += 1;
          }

          burst.dummy.position.copy(particle.position);
          burst.dummy.rotation.set(particle.rotation.x, particle.rotation.y, 0);
          burst.dummy.scale.setScalar(particle.life);
          burst.dummy.updateMatrix();
          burst.mesh.setMatrixAt(particleIndex, burst.dummy.matrix);
        });
        burst.mesh.instanceMatrix.needsUpdate = true;
        if (remaining === 0) {
          threeState.scene.remove(burst.mesh);
          burst.material.dispose();
          burst.geometry.dispose();
          threeState.particles.splice(i, 1);
        }
      }

      const human = state.players[0];
      const isHumanTurn = human && state.currentTurnIndex === 0 && !state.isRoundOver && human.finishRank === null;
      const targetOpen = isHumanTurn ? 1.0 : 0.0;
      threeState.handOpenLerp = THREE.MathUtils.lerp(threeState.handOpenLerp, targetOpen, smooth12);

      // Animate all 3D characters and their 3D card fans
      state.players.forEach((p, idx) => {
        const actor = threeState.seatActors[p.id];
        if (!actor) return;
        const isTurn = state.currentTurnIndex === idx && !state.isRoundOver && p.finishRank === null;

        actor.bodyGroup.position.y = Math.sin(now * 2.2 + idx) * 0.03;
        if (isTurn && !p.isHuman && state.aiThinking) {
          actor.bodyGroup.rotation.y = Math.sin(now * 4.5) * 0.14;
        } else {
          actor.bodyGroup.rotation.y = THREE.MathUtils.lerp(actor.bodyGroup.rotation.y, 0, smooth10);
        }

        const targetOpacity = p.finishRank !== null
          ? 0.45
          : isTurn
            ? (0.55 + Math.sin(now * 5) * 0.25)
            : 0.0;
        actor.spotlightRing.material.color.setHex(p.finishRank !== null ? 0xfbbf24 : 0x10b981);
        actor.spotlightRing.material.opacity = THREE.MathUtils.lerp(
          actor.spotlightRing.material.opacity,
          targetOpacity,
          smooth15
        );

        if (p.isHuman) {
          const open = threeState.handOpenLerp;
          const total = actor.cardMeshes.length;
          const compactViewport = window.innerWidth <= 760;
          const viewportHandScale = THREE.MathUtils.clamp(window.innerWidth / 800, 0.45, 1) *
            (compactViewport ? 0.9 : 1);
          const oneRowCardLimit = Math.max(6, Math.floor(window.innerWidth / 45));
          const twoRows = open > 0.5 && (
            total > 14 ||
            (compactViewport && total > oneRowCardLimit)
          );
          const cardsPerRow = twoRows ? Math.ceil(total / 2) : total;

          const targetHandZ = isHumanTurn ? 5.9 : 6.7;
          const targetHandY = isHumanTurn && compactViewport && twoRows ? 2.72 : 2.50;
          actor.handGroup.position.y = THREE.MathUtils.lerp(
            actor.handGroup.position.y,
            targetHandY,
            smooth12
          );
          actor.handGroup.position.z = THREE.MathUtils.lerp(
            actor.handGroup.position.z,
            targetHandZ,
            smooth12
          );

          actor.cardMeshes.forEach((cm, cIdx) => {
            const rowIndex = twoRows && cIdx >= cardsPerRow ? 1 : 0;
            const rowCardIndex = rowIndex === 0 ? cIdx : cIdx - cardsPerRow;
            const rowCount = rowIndex === 0 ? cardsPerRow : total - cardsPerRow;
            const norm = rowCount <= 1 ? 0 : (rowCardIndex / (rowCount - 1)) - 0.5;
            const isSelected = isHumanTurn && state.selectedCardIds.has(cm.userData.cardId);
            const isHovered = isHumanTurn && threeState.hoveredCardId === cm.userData.cardId && !isSelected;
            const highlightFrame = cm.userData.highlightFrame;
            if (highlightFrame && highlightFrame.visible) {
              const pulse = threeState.reducedMotion ? 0.5 : (Math.sin(now * 3.2) + 1) * 0.5;
              const level = highlightFrame.userData.highlightLevel;
              const baseOpacity = level === 2 ? 0.72 : level === 1 ? 0.52 : 0.58;
              highlightFrame.userData.material.opacity = baseOpacity + pulse * 0.14;
            }

            const openHalfSpread = compactViewport && open > 0.5
              ? Math.max(1, rowCount - 1) * 0.66 * viewportHandScale
              : Math.min(4.0, rowCount * 0.31) * viewportHandScale;
            const closedHalfSpread = compactViewport
              ? Math.min(3.4, rowCount * 0.34) * viewportHandScale
              : Math.min(3.0, rowCount * 0.29) * viewportHandScale;
            const halfSpread = THREE.MathUtils.lerp(closedHalfSpread, openHalfSpread, open);
            const openMaxAngle = twoRows ? 0.12 : Math.min(0.34, rowCount * 0.022);
            const maxAngle = THREE.MathUtils.lerp(0, openMaxAngle, open);

            const targetX = norm * halfSpread * 2;
            const rowOffsetY = twoRows ? (rowIndex === 0 ? 0.48 : -0.48) : 0;
            const archY = rowOffsetY - Math.pow(norm, 2) * 0.36 * open;
            const cardPitch = rowCount > 1 ? (halfSpread * 2) / (rowCount - 1) : 0.82;
            const minCardScale = open > 0.5
              ? (compactViewport ? 0.58 : 0.32)
              : (compactViewport ? 0.56 : total > 8 ? 0.65 : 0.78);
            const cardScale = Math.min(1, Math.max(
              minCardScale,
              cardPitch * 0.92 / (0.82 * Math.cos(maxAngle * 0.5))
            ));
            const liftY = (isSelected ? 0.36 : 0) + (isHovered ? 0.15 : 0);
            const targetY = archY + liftY;
            const closedLayer = open <= 0.5 ? rowCardIndex * 0.006 : 0;
            const targetZ = closedLayer + (twoRows ? rowIndex * 0.08 : 0) + (isSelected ? 0.12 : 0);

            const targetRotX = THREE.MathUtils.lerp(Math.PI * 0.30, Math.PI * 0.36, open);
            const targetRotZ = -norm * maxAngle;

            cm.position.x = THREE.MathUtils.lerp(cm.position.x, targetX, smooth18);
            cm.position.y = THREE.MathUtils.lerp(cm.position.y, targetY, smooth22);
            cm.position.z = THREE.MathUtils.lerp(cm.position.z, targetZ, smooth18);
            cm.rotation.x = THREE.MathUtils.lerp(cm.rotation.x, targetRotX, smooth18);
            cm.rotation.z = THREE.MathUtils.lerp(cm.rotation.z, targetRotZ, smooth18);
            cm.scale.setScalar(cardScale);
          });
        } else {
          // AI Opponent 3D hand animation
          actor.cardMeshes.forEach((cm, cIdx) => {
            let hoverOffset = 0;
            if (isTurn) {
              hoverOffset = state.aiThinking
                ? Math.sin(now * 9 + cIdx * 0.75) * 0.09 + 0.08
                : Math.sin(now * 3.5 + cIdx * 0.4) * 0.03;
            }
            cm.position.y = cm.userData.baseY + hoverOffset;
          });
        }
      });

      updateProjectedSeatLabels();

      if (threeState.renderer && threeState.scene && threeState.camera) {
        threeState.renderer.render(threeState.scene, threeState.camera);
      }
    }

    /**
     * ============================================================================
     * 3. GAME RULES ENGINE (SERI SATU LOGO, POLO 2-BARENGAN BEBAS LOGO)
     * ============================================================================
     */
    const SUITS = [
      { id: 'D', symbol: '♦', name: 'Wajik', power: 1, color: 'text-rose-600' },
      { id: 'C', symbol: '♣', name: 'Keriting', power: 2, color: 'text-slate-900' },
      { id: 'H', symbol: '♥', name: 'Hati', power: 3, color: 'text-rose-600' },
      { id: 'S', symbol: '♠', name: 'Sekop', power: 4, color: 'text-slate-900' }
    ];

    const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

    // Max 3 AI Opponents
    const AI_PROFILES = [
      { name: 'Raka', avatar: '😎' },
      { name: 'Dimas', avatar: '🧢' },
      { name: 'Salsa', avatar: '🎧' }
    ];

    const FIXED_TURN_SPACE_MS = 2000; // Strict fixed 2.0-second transition pause after every move/pass
    const HUMAN_OPENING_TIMEOUT_MS = 10000;
    const HUMAN_TURN_TIMEOUT_MS = 30000;
    const HUMAN_NO_MOVE_TIMEOUT_MS = 3000;
    const SPECIAL_CUTSCENE_DURATION_MS = 4400;
    const ROUND_OUTCOME_DURATION_MS = 3200;
    const MATCH_DEAL_DURATION_MS = 3600;
    const LOBBY_EXIT_DURATION_MS = 520;

    const config = {
      aiCount: 3,
      useJoker: true,
      openerRule: '3S'
    };

    const state = {
      round: 1,
      phase: 'OPENING_THREES',
      players: [],
      finishOrder: [], // Tracks players in order of finishing (Juara 1, Juara 2, ...)
      forcedLastPlayers: [],
      currentTurnIndex: 0,
      openingTurnsCompleted: 0,
      threeSpadeOwnerIndex: 0,
      firstMainLeadPending: false,
      lastFirstPlaceId: null,
      tableCombo: null,
      lastPlayedById: null,
      lastPlayedDisplay: null,
      pokerStopActive: false,
      pendingPokerStop: false,
      pendingPokerStopOwnerId: null,
      selectedCardIds: new Set(),
      mobileHandOpen: false,
      mobileHandSortMode: 'normal',
      mobileHandPreviewKey: '',
      mobileHandPreviewMoves: [],
      isRoundOver: false,
      isTransitioning: false,
      aiThinking: false,
      aiThinkSecondsLeft: 0,
      aiThinkCountdownTimer: null,
      humanTurnSecondsLeft: 0,
      humanTurnCountdownTimer: null,
      turnTimer: null,
      lobbyTransitionTimer: null,
      dealTimer: null,
      isDealing: false,
      specialCutsceneTimer: null,
      specialCutsceneActive: false,
      roundOutcomePending: false,
      roundOutcomeTimer: null,
      fastForwardUsed: false,
      logs: [],
      cachedLegalMoves: [],
      revealAIHands: false,
      hintCycleIdx: 0
    };

    function getRankPower(rank, pokerStopActive = state.pokerStopActive) {
      if (rank === 'JOKER') return 14;
      if (!pokerStopActive) {
        const order = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
        return order.indexOf(rank) + 1;
      } else {
        const order = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
        return order.indexOf(rank) + 1;
      }
    }

    function getSuitObj(suitId) {
      return SUITS.find(s => s.id === suitId);
    }

    function formatCardShort(card) {
      if (card.isJoker) return 'JOKER';
      return `${card.rank}${getSuitObj(card.suit).symbol}`;
    }

    function buildDeck(useJoker) {
      const deck = [];
      for (const r of RANKS) {
        for (const s of SUITS) {
          deck.push({
            id: `${r}_${s.id}`,
            rank: r,
            suit: s.id,
            suitPower: s.power,
            isJoker: false
          });
        }
      }
      if (useJoker) {
        deck.push({
          id: 'JOKER_0',
          rank: 'JOKER',
          suit: 'JOKER',
          suitPower: 5,
          isJoker: true
        });
      }
      return deck;
    }

    function sortCardsByRank(cards) {
      return [...cards].sort((a, b) => {
        const pa = getRankPower(a.rank);
        const pb = getRankPower(b.rank);
        if (pa !== pb) return pa - pb;
        return a.suitPower - b.suitPower;
      });
    }

    function evaluateCombination(cards, pokerStopActive = state.pokerStopActive) {
      if (!cards || cards.length === 0) {
        return { valid: false, reason: 'Pilih kartu dari tangan 3D atau panel kartu.' };
      }

      const n = cards.length;
      const jokers = cards.filter(c => c.isJoker);
      const normals = cards.filter(c => !c.isJoker);
      const hasJoker = jokers.length > 0;

      // 1. SINGLE (NO SUIT TIE-BREAKER!)
      if (n === 1) {
        const c = cards[0];
        if (c.isJoker) {
          return {
            valid: true,
            type: 'SINGLE',
            length: 1,
            mainValue: 14,
            secondaryValue: 0,
            suitPower: 0,
            label: 'Single JOKER',
            jokerDesc: 'Joker sebagai kartu Single tertinggi',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: false
          };
        }
        return {
          valid: true,
          type: 'SINGLE',
          length: 1,
          mainValue: getRankPower(c.rank, pokerStopActive),
          secondaryValue: 0,
          suitPower: 0,
          label: `Single ${c.rank} (${formatCardShort(c)})`,
          jokerDesc: '',
          isPokerStop: false,
          isBom: false,
          bomTier: 0,
          containsTwo: c.rank === '2'
        };
      }

      // 2. DUAAN / PAIR
      if (n === 2) {
        if (hasJoker) {
          const base = normals[0];
          const virtualSuit = base.suit === 'S' ? getSuitObj('H') : getSuitObj('S');
          return {
            valid: true,
            type: 'PAIR',
            length: 2,
            mainValue: getRankPower(base.rank, pokerStopActive),
            secondaryValue: 0,
            suitPower: Math.max(base.suitPower, virtualSuit.power),
            label: `Duaan ${base.rank}`,
            jokerDesc: `Joker → ${base.rank}${virtualSuit.symbol}`,
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: base.rank === '2'
          };
        }
        if (normals[0].rank === normals[1].rank) {
          const rank = normals[0].rank;
          return {
            valid: true,
            type: 'PAIR',
            length: 2,
            mainValue: getRankPower(rank, pokerStopActive),
            secondaryValue: 0,
            suitPower: Math.max(normals[0].suitPower, normals[1].suitPower),
            label: `Duaan ${rank}`,
            jokerDesc: '',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: rank === '2'
          };
        }
        return { valid: false, reason: 'Duaan harus 2 kartu dengan angka sama.' };
      }

      // 3. TIGAAN OR SERI
      if (n === 3) {
        const distinctRanks = new Set(normals.map(c => c.rank));
        if (distinctRanks.size === 1) {
          const rank = normals[0].rank;
          const usedSuits = new Set(normals.map(c => c.suit));
          const virtualSuit = SUITS.slice().reverse().find(s => !usedSuits.has(s.id)) || SUITS[3];
          const maxSuit = hasJoker
            ? Math.max(...normals.map(c => c.suitPower), virtualSuit.power)
            : Math.max(...normals.map(c => c.suitPower));
          return {
            valid: true,
            type: 'TIGAAN',
            length: 3,
            mainValue: getRankPower(rank, pokerStopActive),
            secondaryValue: 0,
            suitPower: maxSuit,
            label: `Tigaan ${rank}`,
            jokerDesc: hasJoker ? `Joker → ${rank}${virtualSuit.symbol}` : '',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: rank === '2'
          };
        }

        const seriRes = checkConsecutiveSequence(normals, hasJoker, pokerStopActive);
        const isSameSuit = new Set(normals.map(c => c.suit)).size === 1;
        if (seriRes.valid && isSameSuit) {
          const suitSymbol = isSameSuit ? getSuitObj(normals[0].suit).symbol : '';
          return {
            valid: true,
            type: 'SERI',
            length: 3,
            mainValue: seriRes.highPower,
            secondaryValue: 0,
            suitPower: seriRes.topSuitPower,
            label: `Seri (${seriRes.lowRank}-${seriRes.midRank}-${seriRes.highRank}${suitSymbol ? ' ' + suitSymbol : ''})`,
            jokerDesc: hasJoker && seriRes.missingRank ? `Joker → ${seriRes.missingRank}${suitSymbol || '♠'}` : '',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: seriRes.containsTwo
          };
        }

        return {
          valid: false,
          reason: '3 kartu harus Tigaan (angka sama) atau Seri (3 berurutan dengan logo sama, misal 3♠-4♠-5♠).'
        };
      }

      // 4. BOM EMPATAN OR POKER STOP
      if (n === 4) {
        const distinctRanks = new Set(normals.map(c => c.rank));
        if (distinctRanks.size === 1) {
          const rank = normals[0].rank;
          const usedSuits = new Set(normals.map(c => c.suit));
          const virtualSuit = SUITS.slice().reverse().find(s => !usedSuits.has(s.id)) || SUITS[3];
          return {
            valid: true,
            type: 'BOM',
            length: 4,
            mainValue: getRankPower(rank, pokerStopActive),
            secondaryValue: 0,
            suitPower: 4,
            label: `BOM! Empatan ${rank}`,
            jokerDesc: hasJoker ? `Joker → ${rank}${virtualSuit.symbol}` : '',
            isPokerStop: false,
            isBom: true,
            bomTier: 1,
            containsTwo: rank === '2'
          };
        }

        const distinctSuits = new Set(normals.map(c => c.suit));
        if (distinctSuits.size === 1) {
          const seqRes = checkConsecutiveSequence(normals, hasJoker, pokerStopActive);
          if (seqRes.valid) {
            const suitObj = getSuitObj(normals[0].suit);
            return {
              valid: true,
              type: 'POKER_STOP',
              length: 4,
              mainValue: seqRes.highPower,
              secondaryValue: 0,
              suitPower: suitObj.power,
              label: `POKER STOP! (${seqRes.lowRank}–${seqRes.highRank} ${suitObj.symbol})`,
              jokerDesc: hasJoker && seqRes.missingRank ? `Joker → ${seqRes.missingRank}${suitObj.symbol}` : '',
              isPokerStop: true,
              isBom: false,
              bomTier: 0,
              containsTwo: seqRes.containsTwo
            };
          }
        }

        return {
          valid: false,
          reason: '4 kartu hanya sah untuk Bom (4 angka sama) atau Poker Stop (4 berurutan satu logo).'
        };
      }

      // 5. BOM STRAIGHT FLUSH | POLO TIGAAN | POLO SERI
      if (n === 5) {
        const distinctSuits = new Set(normals.map(c => c.suit));
        if (distinctSuits.size === 1) {
          const sfRes = checkConsecutiveSequence(normals, hasJoker, pokerStopActive);
          if (sfRes.valid) {
            const suitObj = getSuitObj(normals[0].suit);
            return {
              valid: true,
              type: 'BOM',
              length: 5,
              mainValue: sfRes.highPower,
              secondaryValue: 0,
              suitPower: suitObj.power,
              label: `BOM STRAIGHT FLUSH! (${sfRes.lowRank}–${sfRes.highRank} ${suitObj.symbol})`,
              jokerDesc: hasJoker && sfRes.missingRank ? `Joker → ${sfRes.missingRank}${suitObj.symbol}` : '',
              isPokerStop: false,
              isBom: true,
              bomTier: 2,
              containsTwo: sfRes.containsTwo
            };
          }
        }

        const poloTigaan = detectPoloTigaan(normals, hasJoker, pokerStopActive);
        if (poloTigaan) return poloTigaan;

        const poloSeri = detectPoloSeri(normals, hasJoker, pokerStopActive);
        if (poloSeri) return poloSeri;

        return {
          valid: false,
          reason: '5 kartu harus Polo Seri (3 berurutan satu logo + 2 angka sama, logo bebas), Polo Tigaan (3 sama + 2 barengan), atau Bom Straight Flush.'
        };
      }

      return {
        valid: false,
        reason: 'Jumlah kartu tidak sah.'
      };
    }

    function checkConsecutiveSequence(normals, hasJoker, pokerStopActive) {
      const totalLen = normals.length + (hasJoker ? 1 : 0);
      if (!pokerStopActive && normals.some(c => c.rank === '2')) {
        return { valid: false };
      }

      const rankPowers = normals.map(c => getRankPower(c.rank, pokerStopActive));
      if (new Set(rankPowers).size !== normals.length) {
        return { valid: false };
      }

      const seqOrder = pokerStopActive
        ? ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
        : ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

      let best = null;
      for (let start = 0; start <= seqOrder.length - totalLen; start++) {
        const winRanks = seqOrder.slice(start, start + totalLen);
        const winPowers = winRanks.map(r => getRankPower(r, pokerStopActive));
        if (!rankPowers.every(p => winPowers.includes(p))) continue;

        const missingPowers = winPowers.filter(p => !rankPowers.includes(p));
        if ((hasJoker && missingPowers.length === 1) || (!hasJoker && missingPowers.length === 0)) {
          const highRank = winRanks[winRanks.length - 1];
          const midRank = winRanks[Math.floor(winRanks.length / 2)];
          const lowRank = winRanks[0];
          const highPower = winPowers[winPowers.length - 1];
          const missingRank = missingPowers.length === 1
            ? seqOrder[start + winPowers.indexOf(missingPowers[0])]
            : null;

          const topNormal = normals.find(c => getRankPower(c.rank, pokerStopActive) === highPower);
          let topSuitPower = 4;
          if (topNormal) {
            topSuitPower = topNormal.suitPower;
          } else {
            const distinctSuits = new Set(normals.map(c => c.suit));
            topSuitPower = distinctSuits.size === 1 ? normals[0].suitPower : 4;
          }

          best = {
            valid: true,
            lowRank,
            midRank,
            highRank,
            highPower,
            topSuitPower,
            missingRank,
            containsTwo: winRanks.includes('2')
          };
        }
      }
      return best || { valid: false };
    }

    function detectPoloTigaan(normals, hasJoker, pokerStopActive) {
      const counts = {};
      normals.forEach(c => { counts[c.rank] = (counts[c.rank] || 0) + 1; });
      const ranks = Object.keys(counts);

      if (!hasJoker) {
        if (ranks.length === 2 && (counts[ranks[0]] === 3 || counts[ranks[1]] === 3)) {
          const tripleRank = counts[ranks[0]] === 3 ? ranks[0] : ranks[1];
          const pairRank = counts[ranks[0]] === 2 ? ranks[0] : ranks[1];
          const tripleCards = normals.filter(c => c.rank === tripleRank);
          return {
            valid: true,
            type: 'POLO_TIGAAN',
            length: 5,
            mainValue: getRankPower(tripleRank, pokerStopActive),
            secondaryValue: getRankPower(pairRank, pokerStopActive),
            suitPower: Math.max(...tripleCards.map(c => c.suitPower)),
            label: `Polo Tigaan (${tripleRank}-${tripleRank}-${tripleRank} + ${pairRank}-${pairRank})`,
            jokerDesc: '',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: tripleRank === '2' || pairRank === '2'
          };
        }
        return null;
      } else {
        if (ranks.length !== 2) return null;
        const [rA, rB] = ranks;
        if (counts[rA] === 3 && counts[rB] === 1) {
          return {
            valid: true,
            type: 'POLO_TIGAAN',
            length: 5,
            mainValue: getRankPower(rA, pokerStopActive),
            secondaryValue: getRankPower(rB, pokerStopActive),
            suitPower: Math.max(...normals.filter(c => c.rank === rA).map(c => c.suitPower)),
            label: `Polo Tigaan (${rA}-${rA}-${rA} + ${rB}-${rB})`,
            jokerDesc: `Joker → ${rB}`,
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: rA === '2' || rB === '2'
          };
        }
        if (counts[rB] === 3 && counts[rA] === 1) {
          return {
            valid: true,
            type: 'POLO_TIGAAN',
            length: 5,
            mainValue: getRankPower(rB, pokerStopActive),
            secondaryValue: getRankPower(rA, pokerStopActive),
            suitPower: Math.max(...normals.filter(c => c.rank === rB).map(c => c.suitPower)),
            label: `Polo Tigaan (${rB}-${rB}-${rB} + ${rA}-${rA})`,
            jokerDesc: `Joker → ${rA}`,
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: rA === '2' || rB === '2'
          };
        }
        if (counts[rA] === 2 && counts[rB] === 2) {
          const pA = getRankPower(rA, pokerStopActive);
          const pB = getRankPower(rB, pokerStopActive);
          const tripleRank = pA >= pB ? rA : rB;
          const pairRank = pA >= pB ? rB : rA;
          return {
            valid: true,
            type: 'POLO_TIGAAN',
            length: 5,
            mainValue: Math.max(pA, pB),
            secondaryValue: Math.min(pA, pB),
            suitPower: 4,
            label: `Polo Tigaan (${tripleRank}-${tripleRank}-${tripleRank} + ${pairRank}-${pairRank})`,
            jokerDesc: `Joker → ${tripleRank}♠`,
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: rA === '2' || rB === '2'
          };
        }
        return null;
      }
    }

    function detectPoloSeri(normals, hasJoker, pokerStopActive) {
      const allCards = hasJoker ? [...normals, { id: 'JOKER_0', rank: 'JOKER', isJoker: true }] : [...normals];
      if (allCards.length !== 5) return null;

      let bestPoloSeri = null;

      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 5; j++) {
          const pairSubset = [allCards[i], allCards[j]];
          const seriSubset = allCards.filter((_, idx) => idx !== i && idx !== j);

          const pJokers = pairSubset.filter(c => c.isJoker);
          const pNormals = pairSubset.filter(c => !c.isJoker);
          let pairRank = null;
          let jokerRole = '';

          if (pJokers.length === 0) {
            if (pNormals[0].rank !== pNormals[1].rank) continue;
            pairRank = pNormals[0].rank;
          } else {
            pairRank = pNormals[0].rank;
            jokerRole = `Joker → ${pairRank}`;
          }

          const sJokers = seriSubset.filter(c => c.isJoker);
          const sNormals = seriSubset.filter(c => !c.isJoker);
          if (new Set(sNormals.map(c => c.suit)).size !== 1) continue;
          const seqRes = checkConsecutiveSequence(sNormals, sJokers.length > 0, pokerStopActive);
          if (!seqRes.valid) continue;

          if (sJokers.length > 0 && seqRes.missingRank) {
            jokerRole = `Joker → ${seqRes.missingRank}♠`;
          }

          const pairPower = getRankPower(pairRank, pokerStopActive);
          const candidate = {
            valid: true,
            type: 'POLO_SERI',
            length: 5,
            mainValue: seqRes.highPower,
            suitPower: seqRes.topSuitPower,
            secondaryValue: pairPower,
            label: `Polo Seri (${seqRes.lowRank}-${seqRes.midRank}-${seqRes.highRank} + ${pairRank}-${pairRank})`,
            jokerDesc: jokerRole,
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: seqRes.containsTwo || pairRank === '2'
          };

          if (
            !bestPoloSeri ||
            candidate.mainValue > bestPoloSeri.mainValue ||
            (candidate.mainValue === bestPoloSeri.mainValue && candidate.suitPower > bestPoloSeri.suitPower) ||
            (candidate.mainValue === bestPoloSeri.mainValue &&
              candidate.suitPower === bestPoloSeri.suitPower &&
              candidate.secondaryValue > bestPoloSeri.secondaryValue)
          ) {
            bestPoloSeri = candidate;
          }
        }
      }

      return bestPoloSeri;
    }

    function validateMove(player, cards) {
      if (!cards || cards.length === 0) {
        return { valid: false, reason: 'Pilih kartu dari tangan 3D atau panel kartu.' };
      }

      // PHASE 1: OPENING '3's
      if (state.phase === 'OPENING_THREES') {
        const playerThrees = player.hand.filter(c => c.rank === '3');
        if (playerThrees.length === 0) {
          return { valid: false, reason: 'Kamu tidak punya angka 3, klik PASS.' };
        }
        if (!cards.every(c => c.rank === '3')) {
          return { valid: false, reason: 'Fase Pembukaan: hanya boleh mengeluarkan angka 3!' };
        }
        if (cards.length !== playerThrees.length) {
          return {
            valid: false,
            reason: `Wajib keluarkan semua angka 3 kamu (${playerThrees.length} kartu)!`
          };
        }
        const has3S = cards.some(c => c.suit === 'S');
        return {
          valid: true,
          combo: {
            type: 'OPENING_THREE',
            length: cards.length,
            mainValue: 1,
            secondaryValue: 0,
            suitPower: has3S ? 4 : Math.max(...cards.map(c => c.suitPower)),
            label: `Buang Angka 3 (${cards.map(formatCardShort).join(', ')})`,
            jokerDesc: has3S ? '👑 Pemegang 3♠! Kamu berhak membuka ronde!' : '',
            isPokerStop: false,
            isBom: false,
            bomTier: 0,
            containsTwo: false
          }
        };
      }

      // PHASE 2: MAIN PLAY
      const combo = evaluateCombination(cards, state.pokerStopActive);
      if (!combo.valid) return combo;

      // Free Lead
      if (!state.tableCombo) {
        if (state.firstMainLeadPending && (combo.isBom || combo.isPokerStop)) {
          return {
            valid: false,
            reason: 'Pembuka pertama ronde tidak boleh BOM atau Poker Stop.'
          };
        }
        return { valid: true, combo };
      }

      const tableHasTwo = state.tableCombo.containsTwo && !state.pokerStopActive;
      const tableHasSingleTwo = state.tableCombo.type === 'SINGLE' &&
        state.tableCombo.cards.length === 1 &&
        state.tableCombo.cards[0].rank === '2';
      const tableHasPairOfTwos = state.tableCombo.type === 'PAIR' && state.tableCombo.containsTwo;

      if (tableHasPairOfTwos) {
        return { valid: false, reason: 'Duaan 2 tidak bisa dilawan oleh kombinasi apa pun.' };
      }

      // BOM Counter
      if (combo.isBom) {
        if (state.pokerStopActive) {
          return { valid: false, reason: 'Bom nonaktif karena Poker Stop sudah berjalan.' };
        }
        if (tableHasSingleTwo) return { valid: true, combo };
        return { valid: false, reason: 'BOM hanya bisa dikeluarkan untuk melawan satu kartu 2, bukan pasangan 2.' };
      }

      // POKER STOP Counter
      if (combo.isPokerStop && tableHasTwo && !state.pokerStopActive && !state.pendingPokerStop) {
        return { valid: true, combo };
      }

      if (combo.type !== state.tableCombo.type) {
        const typeNames = {
          SINGLE: 'Satuan (1 kartu)',
          PAIR: 'Duaan (2 barengan)',
          TIGAAN: 'Tigaan (3 angka sama)',
          SERI: 'Seri (3 berurutan)',
          POLO_SERI: 'Polo Seri (3 urut + 2 barengan)',
          POLO_TIGAAN: 'Polo Tigaan (3 sama + 2 barengan)',
          POKER_STOP: 'Poker Stop (4 urut 1 logo)'
        };
        return {
          valid: false,
          reason: `Harus dilawan dengan ${typeNames[state.tableCombo.type] || state.tableCombo.type}!`
        };
      }

      if (combo.type === 'SINGLE') {
        if (combo.mainValue > state.tableCombo.mainValue) {
          return { valid: true, combo };
        }
        return {
          valid: false,
          reason: `Satuan tidak memakai logo! Wajib angka lebih tinggi dari ${state.tableCombo.cards[0].rank}.`
        };
      }

      if (combo.type === 'PAIR') {
        if (combo.mainValue > state.tableCombo.mainValue) {
          return { valid: true, combo };
        }
        return {
          valid: false,
          reason: 'Duaan harus memiliki angka lebih tinggi; logo tidak menentukan kekuatan.'
        };
      }

      if (combo.type === 'POLO_SERI' || combo.type === 'POLO_TIGAAN') {
        if (combo.mainValue > state.tableCombo.mainValue) return { valid: true, combo };
        if (combo.mainValue === state.tableCombo.mainValue) {
          if (combo.suitPower > state.tableCombo.suitPower) return { valid: true, combo };
          if (combo.suitPower === state.tableCombo.suitPower) {
            if (combo.secondaryValue > (state.tableCombo.secondaryValue || 0)) {
              return { valid: true, combo };
            }
            return {
              valid: false,
              reason: '2 barengan pada Polo bebas logo — wajib angka 2 barengan lebih tinggi!'
            };
          }
        }
        return { valid: false, reason: 'Nilai Polo belum cukup tinggi untuk melawan meja.' };
      }

      if (combo.mainValue > state.tableCombo.mainValue) {
        return { valid: true, combo };
      }
      if (combo.mainValue === state.tableCombo.mainValue && combo.suitPower > state.tableCombo.suitPower) {
        return { valid: true, combo };
      }

      return {
        valid: false,
        reason: 'Nilai atau logo kombinasi belum cukup tinggi untuk melawan meja.'
      };
    }

    /**
     * ============================================================================
     * 4. MULTI-WINNER FLOW, FIXED 2S TURN SPACING, & 1–5S AI THINKING
     * ============================================================================
     */
    function clearAllTimers() {
      clearTimeout(state.turnTimer);
      clearTimeout(state.lobbyTransitionTimer);
      clearTimeout(state.dealTimer);
      clearInterval(state.aiThinkCountdownTimer);
      clearInterval(state.humanTurnCountdownTimer);
      state.turnTimer = null;
      state.lobbyTransitionTimer = null;
      state.dealTimer = null;
      state.aiThinkCountdownTimer = null;
      state.humanTurnCountdownTimer = null;
      state.aiThinking = false;
      state.aiThinkSecondsLeft = 0;
      state.humanTurnSecondsLeft = 0;
    }

    function hideSpecialCutscene() {
      clearTimeout(state.specialCutsceneTimer);
      state.specialCutsceneTimer = null;
      state.specialCutsceneActive = false;
      const overlay = document.getElementById('specialCutscene');
      overlay.classList.remove('is-active');
      overlay.setAttribute('aria-hidden', 'true');
      threeState.cameraCinematic = null;
      threeState.cameraShakeRemaining = 0;
      threeState.cameraShakeDuration = 0;
      threeState.cameraShakeStrength = 0;
      threeState.cameraShakeOffset.set(0, 0, 0);
      updateCameraOrbit();

      if (state.roundOutcomePending && state.isRoundOver) {
        state.roundOutcomePending = false;
        showRoundOutcome();
      }
    }

    function showSpecialCutscene(type, playerName, comboLabel) {
      const scenes = {
        BOM: {
          kicker: 'TABLE BREAKER',
          title: 'BOM!',
          subtitle: `${playerName} meledakkan meja dengan ${comboLabel}.`
        },
        POKER_STOP: {
          kicker: 'TRICK INTERRUPTED',
          title: 'POKER STOP',
          subtitle: `${playerName} menghentikan alur permainan.`
        },
        JOKER: {
          kicker: 'WILD CARD • NO COUNTER',
          title: 'JOKER!',
          subtitle: `${playerName} mengambil alih meja dengan ${comboLabel}.`
        }
      };
      const scene = scenes[type];
      if (!scene) return;

      const overlay = document.getElementById('specialCutscene');
      state.specialCutsceneActive = true;
      state.isTransitioning = true;
      triggerSpecialCameraMove(type);
      overlay.dataset.effect = type.toLowerCase();
      overlay.setAttribute('aria-hidden', 'false');
      document.getElementById('specialCutsceneKicker').textContent = scene.kicker;
      document.getElementById('specialCutsceneTitle').textContent = scene.title;
      document.getElementById('specialCutsceneSubtitle').textContent = scene.subtitle;
      overlay.classList.remove('is-active');
      void overlay.offsetWidth;
      overlay.classList.add('is-active');

      clearTimeout(state.specialCutsceneTimer);
      state.specialCutsceneTimer = setTimeout(hideSpecialCutscene, SPECIAL_CUTSCENE_DURATION_MS);
    }

    function hideRoundOutcome() {
      clearTimeout(state.roundOutcomeTimer);
      state.roundOutcomeTimer = null;
      const overlay = document.getElementById('roundOutcomeCutscene');
      overlay.classList.remove('is-active');
      overlay.setAttribute('aria-hidden', 'true');
    }

    function showRoundOutcome() {
      const human = state.players.find(player => player.isHuman);
      if (!human) throw new Error('Cannot show round outcome without a human player.');

      const didWin = human.finishRank === 1 && !human.forcedLastCardLoss;
      const overlay = document.getElementById('roundOutcomeCutscene');
      const rankText = human.forcedLastCardLoss
        ? 'Kalah karena Joker atau 2 sebagai kartu terakhir'
        : human.finishRank > 0
          ? `Juara ${human.finishRank}`
          : 'Kalah';

      overlay.dataset.result = didWin ? 'win' : 'loss';
      document.getElementById('roundOutcomeIcon').textContent = didWin ? '🏆' : '💔';
      document.getElementById('roundOutcomeKicker').textContent = didWin ? 'ROUND VICTORY' : 'ROUND DEFEAT';
      document.getElementById('roundOutcomeTitle').textContent = didWin ? 'KAMU MENANG!' : 'KAMU KALAH';
      document.getElementById('roundOutcomeSubtitle').textContent = didWin
        ? 'Meja ini milikmu. Statistik poin ronde segera tampil.'
        : `${state.finishOrder[0].name} meraih Juara 1. Statistik poin ronde segera tampil.`;
      document.getElementById('roundOutcomeScore').textContent =
        `${rankText}  •  +${human._lastRoundPts || 0} poin`;

      overlay.classList.remove('is-active');
      void overlay.offsetWidth;
      overlay.setAttribute('aria-hidden', 'false');
      overlay.classList.add('is-active');
      state.roundOutcomeTimer = setTimeout(() => {
        hideRoundOutcome();
        document.getElementById('roundResultModal').classList.remove('hidden');
      }, ROUND_OUTCOME_DURATION_MS);
    }

    function getUnfinishedPlayers() {
      return state.players.filter(p => p.finishRank === null);
    }

    function shouldForceHumanMoveAfterSpecial(player) {
      if (!player || player.isHuman !== true || state.phase !== 'MAIN_PLAY') return false;

      const specialOnTable = state.tableCombo && (
        state.tableCombo.isPokerStop ||
        state.tableCombo.cards.some(card => card.isJoker)
      );
      const pendingPokerStopLead =
        state.pendingPokerStop &&
        state.pendingPokerStopOwnerId === player.id &&
        !state.tableCombo;
      const specialFreeLead = pendingPokerStopLead || (!state.tableCombo &&
        state.lastPlayedById === player.id &&
        state.lastPlayedDisplay &&
        /JOKER|POKER/i.test(state.lastPlayedDisplay.label));

      return Boolean((specialOnTable || specialFreeLead) && state.cachedLegalMoves.length > 0);
    }

    function findNextUnfinishedIndex(fromIndex) {
      const total = state.players.length;
      for (let step = 1; step <= total; step++) {
        const idx = (fromIndex + step) % total;
        if (state.players[idx].finishRank === null) return idx;
      }
      return -1;
    }

    function startNewMatch() {
      state.round = 1;
      state.lastFirstPlaceId = null;
      state.players = [
        { id: 'human', name: 'Saya', isHuman: true, avatar: '😎', hand: [], score: 0, passed: false, statusText: '', finishRank: null }
      ];
      for (let i = 0; i < config.aiCount; i++) {
        state.players.push({
          id: `ai_${i}`,
          name: AI_PROFILES[i].name,
          isHuman: false,
          avatar: AI_PROFILES[i].avatar,
          hand: [],
          score: 0,
          passed: false,
          statusText: '',
          finishRank: null
        });
      }
      setupRound(true);
    }

    function setupRound(animateDeal = false) {
      clearAllTimers();
      clear3DDealAnimation();
      state.roundOutcomePending = false;
      hideRoundOutcome();
      hideSpecialCutscene();
      clear3DTablePile();
      state.revealAIHands = false;
      state.finishOrder = [];
      state.forcedLastPlayers = [];
      state.fastForwardUsed = false;
      state.tableCombo = null;
      state.lastPlayedById = null;
      state.lastPlayedDisplay = null;
      state.pokerStopActive = false;
      state.pendingPokerStop = false;
      state.pendingPokerStopOwnerId = null;
      state.firstMainLeadPending = false;
      state.selectedCardIds.clear();
      state.mobileHandOpen = false;
      state.mobileHandSortMode = 'normal';
      state.mobileHandPreviewKey = '';
      state.mobileHandPreviewMoves = [];
      state.isRoundOver = false;
      state.isTransitioning = animateDeal;
      state.isDealing = animateDeal;
      state.logs = [];
      state.openingTurnsCompleted = 0;

      const deck = trueRandomShuffle(buildDeck(config.useJoker));
      state.players.forEach(p => {
        p.hand = [];
        p.passed = false;
        p.statusText = '';
        p.finishRank = null;
        p.forcedLastCardLoss = false;
      });

      const startDealOffset = cryptoRandomInt(state.players.length);
      let idx = 0;
      while (deck.length > 0) {
        const targetIdx = (startDealOffset + idx) % state.players.length;
        state.players[targetIdx].hand.push(deck.pop());
        idx++;
      }

      state.players.forEach(p => {
        p.hand = sortCardsByRank(p.hand);
      });

      const holderIdx = state.players.findIndex(p => p.hand.some(c => c.rank === '3' && c.suit === 'S'));
      state.threeSpadeOwnerIndex = holderIdx >= 0 ? holderIdx : 0;

      if (state.round === 1 || config.openerRule === '3S' || !state.lastFirstPlaceId) {
        state.phase = 'OPENING_THREES';
        state.firstMainLeadPending = true;
        state.currentTurnIndex = 0;
        addLog(`Ronde ${state.round} dimulai! Fase Pembukaan: semua pemain bergiliran membuang angka 3 (jeda 2 detik).`, 'SYSTEM');
      } else {
        state.phase = 'MAIN_PLAY';
        const winIdx = state.players.findIndex(p => p.id === state.lastFirstPlaceId);
        state.currentTurnIndex = winIdx >= 0 ? winIdx : 0;
        addLog(`Ronde ${state.round} dimulai! Juara 1 (${state.players[state.currentTurnIndex].name}) membuka kombinasi bebas.`, 'SYSTEM');
      }

      sync3DSeatsAndHands();
      recomputeHumanLegalMoves();
      renderAll();
      if (animateDeal) {
        start3DCardDeal();
      } else {
        scheduleNextTurnIfAI();
      }
    }

    /**
     * Awards finishing rank (Juara 1, Juara 2, ...) when a player empties their hand.
     * Continues game until only 1 player remains with cards!
     */
    function checkPlayerFinished(player, playedCards = []) {
      if (player.hand.length > 0 || player.finishRank !== null) return false;

      const forbiddenLastCards = playedCards.filter(card => card.isJoker || card.rank === '2');
      if (forbiddenLastCards.length > 0) {
        const losingCards = forbiddenLastCards.map(formatCardShort).join(', ');
        player.finishRank = -1;
        player.passed = true;
        player.forcedLastCardLoss = true;
        player.statusText = `Kalah: ${losingCards} terakhir`;
        state.forcedLastPlayers.push(player);

        addLog(`❌ ${player.name} otomatis kalah karena menghabiskan kartu terakhir dengan ${losingCards}!`, 'SPECIAL');
        showToast(`❌ ${player.name} kalah — Joker/2 tidak boleh menjadi kartu terakhir!`, 'rose');

        const remaining = getUnfinishedPlayers();
        if (remaining.length <= 1) {
          if (remaining.length === 1) {
            const lastPlayer = remaining[0];
            const lastRank = state.finishOrder.length + 1;
            lastPlayer.finishRank = lastRank;
            lastPlayer.statusText = lastRank === state.players.length ? 'Terakhir' : `Juara ${lastRank}`;
            state.finishOrder.push(lastPlayer);
            if (lastRank === 1) state.lastFirstPlaceId = lastPlayer.id;
            addLog(
              lastRank === state.players.length
                ? `🏁 ${lastPlayer.name} menjadi pemain terakhir yang tersisa. Ronde ${state.round} selesai!`
                : `🏆 ${lastPlayer.name} mendapat Juara ${lastRank}; pemain lain sudah selesai atau kalah.`,
              'SYSTEM'
            );
          }
          finalizeRoundStandings();
          return true;
        }
        return false;
      }

      const rank = state.finishOrder.length + 1;
      player.finishRank = rank;
      player.passed = true;
      player.statusText = `Juara ${rank}`;
      state.finishOrder.push(player);

      if (rank === 1) {
        state.lastFirstPlaceId = player.id;
      }

      trigger3DEffectBurst('WIN');
      addLog(`👑 ${player.name} menghabiskan seluruh kartunya dan meraih JUARA ${rank}! Permainan terus berlanjut!`, 'WIN');
      showToast(`👑 ${player.name} meraih JUARA ${rank}! Lanjut ke sisa pemain!`, 'amber');

      // Check if only 1 player remains with cards
      const remaining = getUnfinishedPlayers();
      if (remaining.length <= 1) {
        if (remaining.length === 1) {
          const lastPlayer = remaining[0];
          const lastRank = state.finishOrder.length + 1;
          lastPlayer.finishRank = lastRank;
          lastPlayer.statusText = lastRank === state.players.length ? 'Terakhir' : `Juara ${lastRank}`;
          state.finishOrder.push(lastPlayer);
          if (lastRank === 1) state.lastFirstPlaceId = lastPlayer.id;
          addLog(
            lastRank === state.players.length
              ? `🏁 ${lastPlayer.name} menjadi pemain terakhir yang tersisa. Ronde ${state.round} selesai!`
              : `🏆 ${lastPlayer.name} mendapat Juara ${lastRank}; pemain lain sudah selesai atau kalah.`,
            'SYSTEM'
          );
        }
        finalizeRoundStandings();
        return true;
      }
      return false;
    }

    function fastForwardRemainingAI() {
      const human = state.players[0];
      if (!human || state.isRoundOver || state.isTransitioning || human.finishRank !== 1) return;

      const remaining = getUnfinishedPlayers();
      if (remaining.some(player => player.isHuman)) {
        showToast('Fast-forward hanya tersedia setelah kamu meraih Juara 1.', 'rose');
        return;
      }

      clearAllTimers();
      state.fastForwardUsed = true;
      trueRandomShuffle(remaining).forEach(player => {
        const rank = state.finishOrder.length + 1;
        player.finishRank = rank;
        player.passed = true;
        player.statusText = rank === state.players.length ? 'Terakhir' : `Juara ${rank}`;
        state.finishOrder.push(player);
      });

      addLog('⏩ Sisa permainan di-fast-forward; urutan AI diacak dan poin mengikuti peringkat.', 'SYSTEM');
      finalizeRoundStandings();
    }

    function executePlay(playerIndex, cards, combo) {
      clearAllTimers();
      state.mobileHandOpen = false;
      const player = state.players[playerIndex];
      const specialEffect = combo.isBom
        ? 'BOM'
        : combo.isPokerStop
          ? 'POKER_STOP'
          : cards.length === 1 && cards[0].isJoker
            ? 'JOKER'
            : null;
      const transitionDurationMs = specialEffect
        ? SPECIAL_CUTSCENE_DURATION_MS
        : FIXED_TURN_SPACE_MS;
      if (specialEffect) {
        showSpecialCutscene(specialEffect, player.name, combo.label);
        trigger3DEffectBurst(specialEffect);
      }

      state.lastPlayedDisplay = {
        playerName: player.name,
        label: combo.label,
        note: combo.jokerDesc || ''
      };
      const playedIds = new Set(cards.map(c => c.id));
      player.hand = player.hand.filter(c => !playedIds.has(c.id));
      player.passed = false;
      state.selectedCardIds.clear();
      threeState.hoveredCardId = null;

      // PHASE 1: OPENING THREES (Fixed 2-second transition space)
      if (state.phase === 'OPENING_THREES') {
        const has3S = cards.some(c => c.suit === 'S');
        if (has3S) state.threeSpadeOwnerIndex = playerIndex;

        player.statusText = has3S ? '👑 3♠ Pembuka!' : `Buang ${cards.length}x angka 3`;
        throwCardsTo3DTable(playerIndex, cards);

        addLog(
          `${player.name} mengeluarkan ${cards.map(formatCardShort).join(', ')}${has3S ? ' (Pemegang 3 Sekop!)' : ''}.`,
          has3S ? 'SPECIAL' : 'PLAY'
        );

        state.isTransitioning = true;
        sync3DSeatsAndHands();
        renderAll();

        state.turnTimer = setTimeout(() => {
          state.isTransitioning = false;
          advanceOpeningPhase();
        }, transitionDurationMs);
        return;
      }

      // PHASE 2: MAIN PLAY
      if (!state.tableCombo) state.firstMainLeadPending = false;
      const wasTableTwo = state.tableCombo && state.tableCombo.containsTwo && !state.pokerStopActive;
      const triggeredPokerStopOnTwo = combo.isPokerStop && wasTableTwo && !state.pendingPokerStop;
      const twoOwnerId = triggeredPokerStopOnTwo ? state.lastPlayedById : null;

      // 1. BOM
      if (combo.isBom) {
        throwCardsTo3DTable(playerIndex, cards);

        const burnedNote = wasTableTwo
          ? ' Kartu 2 lawan hangus, kasta 2 turun ke paling bawah, dan pemain lain melewatkan giliran.'
          : ' Kasta 2 turun ke paling bawah dan pemain lain melewatkan giliran.';
        state.tableCombo = null;
        state.lastPlayedById = player.id;
        state.players.forEach(p => {
          if (p.finishRank === null) {
            p.passed = false;
            p.statusText = p.id === player.id ? '💥 BOM! Jalan Bebas' : 'Force Pass';
          }
        });

        addLog(`${player.name} meledakkan ${combo.label}!${burnedNote}`, 'BOM');
        showToast(`💥 BOM! Angka 2 jadi kasta terendah — ${player.name} membuka lagi!`, 'rose');
        activatePokerStopEffect(false);

        const roundEnded = checkPlayerFinished(player, cards);
        sync3DSeatsAndHands();
        renderAll();
        if (roundEnded) return;

        // If Bomber just finished their hand, pass free lead to next unfinished player after 2s space!
        const nextBomLeadIdx = player.finishRank !== null ? findNextUnfinishedIndex(playerIndex) : playerIndex;
        state.isTransitioning = true;
        renderTableHUD();

        state.turnTimer = setTimeout(() => {
          state.isTransitioning = false;
          state.currentTurnIndex = nextBomLeadIdx;
          sync3DSeatsAndHands();
          recomputeHumanLegalMoves();
          renderAll();
          scheduleNextTurnIfAI();
        }, transitionDurationMs);
        return;
      }

      // 2. NORMAL / POKER STOP
      throwCardsTo3DTable(playerIndex, cards);
      if (
        player.hand.length > 0 &&
        !specialEffect &&
        (cards.length >= 3 || combo.containsTwo)
      ) {
        trigger3DEffectBurst('COMBO');
      }

      state.tableCombo = {
        ...combo,
        cards: [...cards],
        ownerId: player.id,
        ownerName: player.name
      };
      state.lastPlayedById = player.id;
      player.statusText = combo.isPokerStop ? '🛑 POKER STOP!' : combo.label;

      state.players.forEach(p => {
        if (p.id !== player.id && p.finishRank === null) p.passed = false;
      });

      addLog(`${player.name} menurunkan ${combo.label}${combo.jokerDesc ? ` (${combo.jokerDesc})` : ''}.`, 'PLAY');

      const roundEnded = checkPlayerFinished(player, cards);
      sync3DSeatsAndHands();
      renderAll();
      if (roundEnded) return;

      if (state.pendingPokerStop && player.id === state.pendingPokerStopOwnerId) {
        activatePokerStopEffect();
      }

      if (cards.length === 1 && cards[0].isJoker) {
        const nextLeaderIdx = player.finishRank === null
          ? playerIndex
          : findNextUnfinishedIndex(playerIndex);
        if (nextLeaderIdx < 0) {
          throw new Error('No active player can lead after a single Joker.');
        }

        const nextLeader = state.players[nextLeaderIdx];
        const leadMessage = player.finishRank === null
          ? `🃏 Single Joker tidak bisa dilawan — ${player.name} langsung mendapat giliran lagi!`
          : `🃏 ${player.name} kalah karena Joker terakhir; ${nextLeader.name} mendapat giliran bebas.`;
        showToast(
          player.finishRank === null
            ? `🃏 Single Joker! ${player.name} jalan lagi.`
            : `🃏 Joker terakhir membuat ${player.name} kalah.`,
          player.finishRank === null ? 'amber' : 'rose'
        );
        state.isTransitioning = true;
        renderAll();
        state.turnTimer = setTimeout(() => {
          state.isTransitioning = false;
          closeTrickAndGrantFreeLead(nextLeaderIdx, nextLeader.name, leadMessage);
        }, transitionDurationMs);
        return;
      }

      // 3. Poker Stop on a single 2 gives the 2-owner a free lead before 2 drops.
      if (triggeredPokerStopOnTwo && twoOwnerId) {
        const twoOwnerIdx = state.players.findIndex(p => p.id === twoOwnerId);
        const twoOwner = state.players[twoOwnerIdx];

        // Only give pending turn if the 2-owner hasn't already finished
        if (twoOwner && twoOwner.finishRank === null) {
          state.pendingPokerStop = true;
          state.pendingPokerStopOwnerId = twoOwnerId;
          state.tableCombo = null;
          state.players.forEach(p => {
            if (p.finishRank === null) {
              p.passed = false;
              p.statusText = p.id === twoOwnerId ? 'Buka Bebas (2 belum turun)' : '';
            }
          });

          addLog(`🛑 POKER STOP! Meja dibuka untuk ${twoOwner.name}; ia bebas membuka kombinasi sebelum angka 2 turun kasta.`, 'SPECIAL');
          showToast(`🛑 ${twoOwner.name} membuka kombinasi bebas sebelum angka 2 turun!`, 'amber');

          state.isTransitioning = true;
          renderAll();

          state.turnTimer = setTimeout(() => {
            state.isTransitioning = false;
            state.currentTurnIndex = twoOwnerIdx;
            sync3DSeatsAndHands();
            recomputeHumanLegalMoves();
            renderAll();
            scheduleNextTurnIfAI();
          }, transitionDurationMs);
          return;
        } else {
          activatePokerStopEffect(false);
        }
      }

      if (combo.isPokerStop && !state.pokerStopActive) {
        activatePokerStopEffect(false);
      }

      if (state.pendingPokerStop && player.id === state.pendingPokerStopOwnerId) {
        activatePokerStopEffect();
      }

      // Strict fixed 2.0-second transition space before advancing to next player
      state.isTransitioning = true;
      renderTableHUD();
      state.turnTimer = setTimeout(() => {
        state.isTransitioning = false;
        advanceMainTurn();
      }, transitionDurationMs);
    }

    function executePass(playerIndex) {
      const player = state.players[playerIndex];
      if (state.phase === 'OPENING_THREES' && player.hand.some(card => card.rank === '3')) {
        if (player.isHuman) showToast('Kamu masih punya angka 3 yang wajib dibuang.', 'rose');
        return;
      }
      if (
        state.pendingPokerStop &&
        state.pendingPokerStopOwnerId === player.id &&
        !state.tableCombo
      ) {
        if (player.isHuman) showToast('Kamu harus membuka kombinasi sebelum angka 2 turun kasta.', 'amber');
        return;
      }

      clearAllTimers();

      if (state.phase === 'OPENING_THREES') {
        const hasThrees = player.hand.some(card => card.rank === '3');
        player.statusText = hasThrees ? 'Pass' : 'Tidak ada 3';
        addLog(
          hasThrees
            ? `${player.name} melewati fase angka 3.`
            : `${player.name} tidak memiliki kartu angka 3.`,
          'PASS'
        );

        state.isTransitioning = true;
        renderAll();
        state.turnTimer = setTimeout(() => {
          state.isTransitioning = false;
          advanceOpeningPhase();
        }, FIXED_TURN_SPACE_MS);
        return;
      }

      player.passed = true;
      player.statusText = 'Pass';
      addLog(`${player.name} memilih Pass.`, 'PASS');

      if (state.pendingPokerStop && player.id === state.pendingPokerStopOwnerId) {
        activatePokerStopEffect();
      }

      state.isTransitioning = true;
      renderAll();

      // Strict fixed 2.0-second transition space after Pass
      state.turnTimer = setTimeout(() => {
        state.isTransitioning = false;

        const unfinished = getUnfinishedPlayers();
        const activeNonPassers = unfinished.filter(p => !p.passed);
        const lastOwner = state.players.find(p => p.id === state.lastPlayedById);

        // Case A: Last card owner is still active and all other unfinished players passed back to them
        if (lastOwner && lastOwner.finishRank === null && activeNonPassers.length === 1 && activeNonPassers[0].id === lastOwner.id) {
          const leaderIdx = state.players.findIndex(p => p.id === lastOwner.id);
          closeTrickAndGrantFreeLead(leaderIdx, lastOwner.name);
          return;
        }

        // Case B: Last card owner ALREADY FINISHED their hand, and all remaining active players passed!
        if (lastOwner && lastOwner.finishRank !== null && activeNonPassers.length === 0) {
          const ownerOriginalIdx = state.players.findIndex(p => p.id === lastOwner.id);
          const nextLeaderIdx = findNextUnfinishedIndex(ownerOriginalIdx);
          if (nextLeaderIdx >= 0) {
            closeTrickAndGrantFreeLead(nextLeaderIdx, state.players[nextLeaderIdx].name);
            return;
          }
        }

        advanceMainTurn();
      }, FIXED_TURN_SPACE_MS);
    }

    function closeTrickAndGrantFreeLead(
      leaderIdx,
      leaderName,
      logMessage = `Semua pemain Pass. Putaran ditutup — ${leaderName} bebas membuka kombinasi baru!`
    ) {
      state.tableCombo = null;
      state.players.forEach(p => {
        if (p.finishRank === null) {
          p.passed = false;
          p.statusText = p.id === state.players[leaderIdx].id ? 'Buka Bebas' : '';
        }
      });
      state.currentTurnIndex = leaderIdx;
      addLog(logMessage, 'SYSTEM');
      sync3DSeatsAndHands();
      recomputeHumanLegalMoves();
      renderAll();
      scheduleNextTurnIfAI();
    }

    function advanceOpeningPhase() {
      state.openingTurnsCompleted += 1;
      if (state.openingTurnsCompleted >= state.players.length) {
        const starter = state.players[state.threeSpadeOwnerIndex];
        addLog(`Semua angka 3 sudah turun! Pemegang 3♠ (${starter.name}) memulai permainan dengan membuka kombinasi bebas!`, 'SPECIAL');
        showToast(`👑 ${starter.name} (3♠) membuka permainan!`, 'emerald');

        state.phase = 'MAIN_PLAY';
        state.tableCombo = null;
        state.currentTurnIndex = state.threeSpadeOwnerIndex;
        state.players.forEach(p => {
          p.passed = false;
          p.statusText = p.id === starter.id ? 'Pembuka Ronde' : '';
        });
        sync3DSeatsAndHands();
        recomputeHumanLegalMoves();
        renderAll();
        scheduleNextTurnIfAI();
        return;
      }

      state.currentTurnIndex = (state.currentTurnIndex + 1) % state.players.length;
      sync3DSeatsAndHands();
      recomputeHumanLegalMoves();
      renderAll();
      scheduleNextTurnIfAI();
    }

    function advanceMainTurn() {
      const total = state.players.length;
      let nextIdx = (state.currentTurnIndex + 1) % total;
      let safety = 0;

      while (
        (state.players[nextIdx].finishRank !== null ||
          (state.players[nextIdx].passed &&
            !(state.pendingPokerStop && state.players[nextIdx].id === state.pendingPokerStopOwnerId))) &&
        safety < total
      ) {
        nextIdx = (nextIdx + 1) % total;
        safety++;
      }

      state.currentTurnIndex = nextIdx;
      sync3DSeatsAndHands();
      recomputeHumanLegalMoves();
      renderAll();
      scheduleNextTurnIfAI();
    }

    function activatePokerStopEffect(emitBurst = true) {
      if (emitBurst) trigger3DEffectBurst('POKER_STOP');
      state.pendingPokerStop = false;
      state.pendingPokerStopOwnerId = null;
      state.pokerStopActive = true;
      state.players.forEach(p => {
        p.hand = sortCardsByRank(p.hand);
      });
      sync3DSeatsAndHands();
      addLog(`⚡ EFEK POKER STOP AKTIF! Semua angka 2 sekarang turun ke kasta PALING BAWAH (2 < 3 < ... < A)!`, 'SPECIAL');
      showToast('⚡ POKER STOP AKTIF! Angka 2 turun ke paling bawah!', 'amber');
    }

    function shouldAIQuickPass(player) {
      const combo = state.tableCombo;
      if (
        player.isHuman ||
        state.phase !== 'MAIN_PLAY' ||
        state.pendingPokerStop ||
        !combo
      ) return false;

      if (combo.type === 'PAIR' && combo.containsTwo) return true;
      if (
        !['SINGLE', 'PAIR'].includes(combo.type) ||
        state.players.some(p => p.hand.some(card => card.isJoker))
      ) return false;

      if (combo.containsTwo) return true;

      const noTwosLeft = !state.players.some(p => p.hand.some(card => card.rank === '2'));
      return noTwosLeft && combo.mainValue === getRankPower('A');
    }

    function shouldAIImmediatelyPassSpecial(player) {
      return Boolean(
        player &&
        !player.isHuman &&
        state.phase === 'MAIN_PLAY' &&
        state.tableCombo &&
        (state.tableCombo.isPokerStop || state.tableCombo.isBom)
      );
    }

    function finalizeRoundStandings() {
      const forcedLosers = [...state.forcedLastPlayers].reverse();
      state.forcedLastPlayers = [];
      state.revealAIHands = false;
      forcedLosers.forEach(player => {
        player.finishRank = state.finishOrder.length + 1;
        state.finishOrder.push(player);
      });

      state.isRoundOver = true;
      state.isTransitioning = true;
      clearAllTimers();

      const totalPlayers = state.players.length;
      const pointScale = [3, 2, 1];
      const lastRankIndex = state.finishOrder.length - 1;

      state.finishOrder.forEach((p, idx) => {
        const pts = p.forcedLastCardLoss || idx === lastRankIndex ? 0 : (pointScale[idx] || 0);
        p.score += pts;
        p._lastRoundPts = pts;
      });

      sync3DSeatsAndHands();
      renderAll();
      document.getElementById('roundResultModal').classList.add('hidden');

      const juara1 = state.finishOrder[0];
      document.getElementById('resultTrophy').textContent = juara1.isHuman ? '🏆' : '🏅';
      document.getElementById('resultTitle').textContent = `Klasemen Akhir Ronde ${state.round}`;
      document.getElementById('resultSubtitle').textContent = state.fastForwardUsed
        ? `Juara 1: ${juara1.name} • Sisa urutan AI diacak secara adil.`
        : `Juara 1: ${juara1.name} • Permainan selesai hingga 1 pemain terakhir.`;

      const sb = document.getElementById('scoreboardList');
      sb.innerHTML = '';
      state.finishOrder.forEach((p, idx) => {
        const rankNum = idx + 1;
        const isLast = rankNum === totalPlayers;
        const medal = p.forcedLastCardLoss
          ? '❌ Kalah'
          : isLast ? '💀 Terakhir' : rankNum === 1 ? '👑 Juara 1' : rankNum === 2 ? '🥈 Juara 2' : '🥉 Juara 3';
        const remInfo = p.hand.length > 0 ? ` • Sisa ${p.hand.length} kartu` : '';
        sb.innerHTML += `
          <div class="flex items-center justify-between py-2 px-3 rounded-2xl ${rankNum === 1 ? 'bg-emerald-500/15 border border-emerald-500/35' : 'bg-slate-900/60'}">
            <div class="flex items-center gap-2.5">
              <span class="text-xs font-extrabold ${isLast || p.forcedLastCardLoss ? 'text-rose-400' : 'text-amber-300'}">${medal}</span>
              <span>${p.avatar}</span>
              <div>
                <div class="text-xs sm:text-sm font-bold text-white">${p.name}</div>
                <div class="text-[10px] text-slate-400">+${p._lastRoundPts} poin ronde ini${remInfo}</div>
              </div>
            </div>
            <div class="text-xs sm:text-sm font-extrabold text-emerald-400">${p.score} Total</div>
          </div>
        `;
      });

      if (state.specialCutsceneActive) {
        state.roundOutcomePending = true;
      } else {
        showRoundOutcome();
      }
    }

    /**
     * ============================================================================
     * 5. TACTICAL AI ENGINE WITH RANDOM 1.0–5.0 SECOND THINKING TIME
     * ============================================================================
     */
    function scheduleNextTurnIfAI() {
      clearAllTimers();
      if (state.isRoundOver || state.isTransitioning) return;
      const currentPlayer = state.players[state.currentTurnIndex];
      if (!currentPlayer || currentPlayer.finishRank !== null) return;

      if (state.phase === 'OPENING_THREES' && !currentPlayer.hand.some(card => card.rank === '3')) {
        executePass(state.currentTurnIndex);
        return;
      }

      if (
        state.phase === 'MAIN_PLAY' &&
        state.tableCombo &&
        currentPlayer.hand.length < state.tableCombo.cards.length
      ) {
        executePass(state.currentTurnIndex);
        return;
      }

      if (!currentPlayer.isHuman && state.phase === 'OPENING_THREES') {
        runTacticalAITurn(state.currentTurnIndex);
        return;
      }

      if (!currentPlayer.isHuman) {
        if (shouldAIImmediatelyPassSpecial(currentPlayer)) {
          executePass(state.currentTurnIndex);
          return;
        }

        if (shouldAIQuickPass(currentPlayer)) {
          runTacticalAITurn(state.currentTurnIndex);
          return;
        }

        // Random thinking duration between 1.0s and 5.0s (1000 - 5000 ms)
        const thinkDurationMs = 1000 + cryptoRandomInt(4001);
        state.aiThinking = true;
        state.aiThinkSecondsLeft = Math.ceil(thinkDurationMs / 1000);
        renderTableHUD();

        state.aiThinkCountdownTimer = setInterval(() => {
          if (state.aiThinkSecondsLeft > 1) {
            state.aiThinkSecondsLeft -= 1;
            renderTableHUD();
          }
        }, 1000);

        state.turnTimer = setTimeout(() => {
          clearInterval(state.aiThinkCountdownTimer);
          state.aiThinking = false;
          runTacticalAITurn(state.currentTurnIndex);
        }, thinkDurationMs);
      } else {
        state.aiThinking = false;
        const isOpeningTurn = state.phase === 'OPENING_THREES';
        const hasNoLegalResponse = !isOpeningTurn &&
          state.tableCombo !== null &&
          state.cachedLegalMoves.length === 0;
        const timeoutMs = isOpeningTurn
          ? HUMAN_OPENING_TIMEOUT_MS
          : hasNoLegalResponse
            ? HUMAN_NO_MOVE_TIMEOUT_MS
            : HUMAN_TURN_TIMEOUT_MS;
        state.humanTurnSecondsLeft = Math.ceil(timeoutMs / 1000);
        renderTableHUD();

        state.humanTurnCountdownTimer = setInterval(() => {
          if (state.humanTurnSecondsLeft > 0) {
            state.humanTurnSecondsLeft -= 1;
            renderTableHUD();
          }
        }, 1000);

        state.turnTimer = setTimeout(() => {
          if (
            state.currentTurnIndex === 0 &&
            !state.isRoundOver &&
            !state.isTransitioning &&
            state.players[0].finishRank === null
          ) {
            if (state.phase === 'OPENING_THREES') {
              const openingThrees = state.players[0].hand.filter(card => card.rank === '3');
              if (openingThrees.length > 0) {
                const forcedMove = validateMove(state.players[0], openingThrees);
                if (!forcedMove.valid) {
                  throw new Error(`Could not force-play opening threes: ${forcedMove.reason}`);
                }
                executePlay(0, openingThrees, forcedMove.combo);
                return;
              }
            }
            if (shouldForceHumanMoveAfterSpecial(state.players[0])) {
              const forcedMove = state.cachedLegalMoves[0];
              showToast(`⏰ Waktu habis — ${forcedMove.combo.label} dimainkan otomatis.`, 'amber');
              executePlay(0, forcedMove.cards, forcedMove.combo);
              return;
            }
            executePass(0);
          }
        }, timeoutMs);
      }
    }

    function scoreTacticalMove(ai, move, isFreeLead) {
      const { cards, combo } = move;
      const remaining = ai.hand.filter(c => !cards.some(sc => sc.id === c.id));
      const unfinishedOpponents = state.players.filter(p => p.id !== ai.id && p.finishRank === null);
      const minOpponentCards = unfinishedOpponents.length > 0
        ? Math.min(...unfinishedOpponents.map(p => p.hand.length))
        : 10;
      const opponentDanger = minOpponentCards <= 3;

      if (remaining.length === 0) {
        return cards.some(card => card.isJoker || card.rank === '2') ? -100000 : 100000;
      }

      if (remaining.length === 1 && (remaining[0].isJoker || remaining[0].rank === '2')) {
        return -5000;
      }

      let score = 0;

      const rankCountsBefore = {};
      ai.hand.forEach(c => { if (!c.isJoker) rankCountsBefore[c.rank] = (rankCountsBefore[c.rank] || 0) + 1; });

      if (cards.length === 1 && !cards[0].isJoker) {
        const r = cards[0].rank;
        if (rankCountsBefore[r] === 2) score -= 42;
        if (rankCountsBefore[r] === 3) score -= 70;
        if (rankCountsBefore[r] === 4) score -= 120;
      }

      const usesJoker = cards.some(c => c.isJoker);
      const usesTwo = combo.containsTwo && !state.pokerStopActive;
      const usesAce = cards.some(c => c.rank === 'A');

      if (isFreeLead) {
        score += cards.length * 24;
        score -= combo.mainValue * 4.5;

        if (usesJoker) score -= ai.hand.length > 4 ? 140 : 20;
        if (usesTwo) {
          score += (ai.hand.length >= 2 && ai.hand.length <= 4) ? 55 : -110;
        }
        if (usesAce && ai.hand.length > 5) score -= 35;
      } else {
        if (combo.isBom && state.tableCombo && state.tableCombo.containsTwo) {
          return 900 + combo.mainValue;
        }
        if (combo.isPokerStop && state.tableCombo && state.tableCombo.containsTwo && !state.pokerStopActive) {
          return 850 + combo.mainValue;
        }

        score -= combo.mainValue * 6;
        score -= combo.suitPower * 0.8;

        if (usesJoker) {
          score += (opponentDanger || ai.hand.length <= 3) ? 45 : -160;
        }
        if (usesTwo) {
          score += (opponentDanger || ai.hand.length <= 4) ? 40 : -115;
        }
        if (usesAce && !opponentDanger && ai.hand.length > 6 && state.tableCombo.mainValue < 9) {
          score -= 45;
        }
      }

      return score;
    }

    function runTacticalAITurn(playerIndex) {
      if (state.isRoundOver) return;
      const ai = state.players[playerIndex];

      if (state.phase === 'OPENING_THREES') {
        const threes = ai.hand.filter(c => c.rank === '3');
        if (threes.length > 0) {
          const check = validateMove(ai, threes);
          executePlay(playerIndex, threes, check.combo);
        } else {
          executePass(playerIndex);
        }
        return;
      }

      let candidates = generateAllLegalMoves(ai);
      if (shouldAIQuickPass(ai)) {
        candidates = candidates.filter(move => move.combo.isBom || move.combo.isPokerStop);
      }
      if (candidates.length === 0) {
        executePass(playerIndex);
        return;
      }

      const isFreeLead = state.tableCombo === null;
      const scoredMoves = candidates
        .map(m => ({ move: m, score: scoreTacticalMove(ai, m, isFreeLead) }))
        .sort((a, b) => b.score - a.score);

      const bestEntry = scoredMoves[0];

      if (!isFreeLead && bestEntry.score < -75) {
        executePass(playerIndex);
        return;
      }

      executePlay(playerIndex, bestEntry.move.cards, bestEntry.move.combo);
    }

    function generateAllLegalMoves(player) {
      const hand = player.hand;
      if (state.phase === 'OPENING_THREES') {
        const threes = hand.filter(c => c.rank === '3');
        if (threes.length === 0) return [];
        const res = validateMove(player, threes);
        return res.valid ? [{ cards: threes, combo: res.combo }] : [];
      }

      const results = [];
      const seenKeys = new Set();
      const tryAdd = (subset) => {
        const key = subset.map(c => c.id).sort().join('|');
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const res = validateMove(player, subset);
        if (res.valid) {
          results.push({ cards: subset, combo: res.combo });
        }
      };

      const jokers = hand.filter(c => c.isJoker);
      const normals = hand.filter(c => !c.isJoker);

      for (const c of hand) tryAdd([c]);

      const byRank = {};
      for (const c of normals) {
        if (!byRank[c.rank]) byRank[c.rank] = [];
        byRank[c.rank].push(c);
      }

      const pairsList = [];
      const triplesList = [];

      for (const rank of Object.keys(byRank)) {
        const group = byRank[rank];
        if (group.length >= 2) {
          const p = group.slice(0, 2);
          tryAdd(p);
          pairsList.push(p);
        }
        if (group.length >= 3) {
          const t = group.slice(0, 3);
          tryAdd(t);
          triplesList.push(t);
        }
        if (group.length === 4) {
          tryAdd(group.slice(0, 4));
        }

        if (jokers.length > 0) {
          if (group.length >= 1) {
            const pj = [group[0], jokers[0]];
            tryAdd(pj);
            pairsList.push(pj);
          }
          if (group.length >= 2) {
            const tj = [group[0], group[1], jokers[0]];
            tryAdd(tj);
            triplesList.push(tj);
          }
          if (group.length >= 3) {
            tryAdd([group[0], group[1], group[2], jokers[0]]);
          }
        }
      }

      const serisList = [];
      const bySuit = { D: [], C: [], H: [], S: [] };
      normals.forEach(c => bySuit[c.suit].push(c));

      for (const s of ['D', 'C', 'H', 'S']) {
        findConsecutiveRuns(bySuit[s], jokers, 3, run => {
          tryAdd(run);
          serisList.push(run);
        });
        findConsecutiveRuns(bySuit[s], jokers, 4, run => tryAdd(run));
        findConsecutiveRuns(bySuit[s], jokers, 5, run => tryAdd(run));
      }

      for (const t of triplesList) {
        const tIds = new Set(t.map(c => c.id));
        for (const p of pairsList) {
          if (p.some(c => tIds.has(c.id))) continue;
          tryAdd([...t, ...p]);
        }
      }

      for (const s of serisList) {
        const sIds = new Set(s.map(c => c.id));
        for (const p of pairsList) {
          if (p.some(c => sIds.has(c.id))) continue;
          tryAdd([...s, ...p]);
        }
      }

      return results;
    }

    function findConsecutiveRuns(pool, jokers, targetLen, callback) {
      if (pool.length + jokers.length < targetLen) return;
      const seqOrder = state.pokerStopActive
        ? ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
        : ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

      const repByRank = {};
      for (const c of pool) {
        if (!repByRank[c.rank]) repByRank[c.rank] = c;
      }

      for (let start = 0; start <= seqOrder.length - targetLen; start++) {
        const win = seqOrder.slice(start, start + targetLen);
        const matched = [];
        let missing = 0;
        for (const r of win) {
          if (repByRank[r]) matched.push(repByRank[r]);
          else missing++;
        }
        if (missing === 0) {
          callback(matched);
        } else if (missing === 1 && jokers.length > 0) {
          callback([...matched, jokers[0]]);
        }
      }
    }

    function recomputeHumanLegalMoves() {
      const human = state.players[0];
      if (!human || state.isRoundOver || state.currentTurnIndex !== 0 || human.finishRank !== null) {
        state.cachedLegalMoves = [];
        state.hintCycleIdx = 0;
        return;
      }
      state.cachedLegalMoves = generateAllLegalMoves(human);
      state.hintCycleIdx = 0;
    }

    /**
     * ============================================================================
     * 6. FLOATING HUD & ACTION PILLS RENDERING (ZERO 2D HAND CARDS)
     * ============================================================================
     */
    function renderAll() {
      renderTopBadges();
      renderTableHUD();
      updateHuman3DCardHighlights();
      renderActionHUD();
      renderLog();
    }

    function renderTopBadges() {
      document.getElementById('roundBadge').textContent = `Ronde ${state.round}`;

      const phaseBadge = document.getElementById('phaseBadge');
      if (state.phase === 'OPENING_THREES') {
        phaseBadge.className = 'px-3 py-1 rounded-full bg-slate-950/70 border border-sky-400/45 text-sky-300 font-extrabold text-xs backdrop-blur-md shadow-lg';
        phaseBadge.textContent = 'Fase 1: Buang Angka 3';
      } else {
        const remCount = getUnfinishedPlayers().length;
        phaseBadge.className = 'px-3 py-1 rounded-full bg-slate-950/70 border border-emerald-400/35 text-emerald-300 font-bold text-xs backdrop-blur-md shadow-lg';
        phaseBadge.textContent = `Fase 2 • Sisa ${remCount} Pemain`;
      }

      const psBadge = document.getElementById('pokerStopBadge');
      if (state.pokerStopActive) {
        psBadge.className = 'px-3 py-1 rounded-full bg-amber-950/80 border border-amber-400/60 text-amber-300 font-extrabold text-xs flex items-center gap-1.5 backdrop-blur-md shadow-lg';
        psBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span><span>POKER STOP: 2 Paling Bawah</span>`;
      } else {
        psBadge.className = 'hidden';
        psBadge.textContent = '';
      }
    }

    function renderTableHUD() {
      const currentPlayer = state.players[state.currentTurnIndex];
      const turnBanner = document.getElementById('turnBanner');
      const turnClasses = 'px-4 py-1.5 rounded-full text-xs sm:text-sm font-extrabold shadow-xl backdrop-blur-md mb-1.5';

      if (state.isRoundOver) {
        turnBanner.textContent = '🏆 Ronde Selesai!';
        turnBanner.className = `${turnClasses} bg-slate-950/80 border border-amber-400/60 text-amber-200`;
      } else if (state.isTransitioning) {
        turnBanner.textContent = state.isDealing
          ? '🃏 Kartu sedang dibagikan...'
          : '⏱️ Jeda 2 detik antar giliran...';
        turnBanner.className = state.isDealing
          ? `${turnClasses} bg-sky-950/80 border border-sky-400/50 text-sky-200`
          : `${turnClasses} bg-slate-950/80 border border-slate-600/70 text-slate-300`;
      } else if (!currentPlayer) {
        turnBanner.textContent = 'Menyiapkan meja 3D...';
        turnBanner.className = `${turnClasses} bg-slate-950/80 border border-slate-700 text-slate-300`;
      } else if (!currentPlayer.isHuman) {
        turnBanner.textContent = `🤔 ${currentPlayer.name} sedang berpikir (${state.aiThinkSecondsLeft}s)...`;
        turnBanner.className = `${turnClasses} bg-slate-950/80 border border-sky-500/45 text-sky-300`;
      } else if (state.phase === 'OPENING_THREES') {
        const threeCount = currentPlayer.hand.filter(c => c.rank === '3').length;
        turnBanner.textContent = threeCount > 0
          ? `🔵 Fase Buang 3: Pilih semua angka 3 dari tangan 3D atau panel kartu (${threeCount} kartu)! ${state.humanTurnSecondsLeft}s`
          : '🔵 Fase Buang 3: Tidak punya angka 3 — klik PASS';
        turnBanner.className = `${turnClasses} bg-sky-950/85 border border-sky-400 text-sky-200`;
      } else {
        const forceSpecialMove = shouldForceHumanMoveAfterSpecial(currentPlayer);
        turnBanner.textContent = state.tableCombo
          ? (state.cachedLegalMoves.length === 0
            ? `⚠️ Tidak ada kartu yang bisa melawan — auto-pass ${state.humanTurnSecondsLeft}s`
            : forceSpecialMove
              ? `Counter (${state.humanTurnSecondsLeft}s) • auto-main saat waktu habis.`
              : `Pilih kartu dari tangan 3D atau panel kartu untuk melawan meja (${state.humanTurnSecondsLeft}s).`)
          : forceSpecialMove
            ? `Buka kombinasi (${state.humanTurnSecondsLeft}s) • auto-main saat waktu habis.`
            : `Giliranmu membuka kombinasi — pilih kartu dari tangan 3D atau panel kartu (${state.humanTurnSecondsLeft}s).`;
        turnBanner.className = `${turnClasses} bg-emerald-950/85 border border-emerald-400/60 text-emerald-200`;
      }

      const humanTurnTimerBadge = document.getElementById('humanTurnTimerBadge');
      const isTimedHumanTurn = currentPlayer &&
        currentPlayer.isHuman &&
        state.humanTurnSecondsLeft > 0 &&
        !state.isRoundOver &&
        !state.isTransitioning;
      const isAutoPassTurn = state.phase === 'MAIN_PLAY' &&
        state.tableCombo !== null &&
        state.cachedLegalMoves.length === 0;
      document.getElementById('lowTimeAura').classList.toggle(
        'is-active',
        Boolean(
          isTimedHumanTurn &&
          state.phase !== 'OPENING_THREES' &&
          !isAutoPassTurn &&
          state.humanTurnSecondsLeft < 10
        )
      );
      humanTurnTimerBadge.classList.toggle('hidden', !isTimedHumanTurn);
      if (isTimedHumanTurn) {
        const hasNoLegalResponse = state.phase === 'MAIN_PLAY' &&
          state.tableCombo !== null &&
          state.cachedLegalMoves.length === 0;
        const forceSpecialMove = shouldForceHumanMoveAfterSpecial(currentPlayer);
        humanTurnTimerBadge.textContent = state.phase === 'OPENING_THREES'
          ? `⏱️ Buang 3 ${state.humanTurnSecondsLeft}s`
          : hasNoLegalResponse
            ? `⏱️ Auto-pass ${state.humanTurnSecondsLeft}s`
            : forceSpecialMove
              ? `⏱️ Auto-main ${state.humanTurnSecondsLeft}s`
            : `⏱️ Giliran ${state.humanTurnSecondsLeft}s`;
      }

      const pendingBanner = document.getElementById('pendingPokerStopBanner');
      pendingBanner.classList.toggle('hidden', !state.pendingPokerStop);
      if (state.pendingPokerStop) {
        const pendingPlayer = state.players.find(p => p.id === state.pendingPokerStopOwnerId);
        document.getElementById('pending2PlayerName').textContent = pendingPlayer ? pendingPlayer.name : 'Pemain';
      }

      const comboHeader = document.getElementById('tableComboHeader');
      const subNote = document.getElementById('tableSubNote');
      const lastPlayOverlay = document.getElementById('tableFloatingCombo');
      lastPlayOverlay.classList.toggle('hidden', !state.lastPlayedDisplay);
      if (state.lastPlayedDisplay) {
        comboHeader.textContent = `${state.lastPlayedDisplay.playerName}: ${state.lastPlayedDisplay.label}`;
        subNote.textContent = state.lastPlayedDisplay.note;
      } else {
        comboHeader.textContent = '';
        subNote.textContent = '';
      }
    }

    function renderAIHandPeekPanel(canPeekAIHands) {
      const panel = document.getElementById('aiHandPeekPanel');
      const isVisible = canPeekAIHands && state.revealAIHands;
      panel.classList.toggle('hidden', !isVisible);
      panel.setAttribute('aria-hidden', String(!isVisible));
      if (!isVisible) return;

      const opponents = state.players.filter(player => !player.isHuman && player.finishRank === null);
      document.getElementById('aiPeekPlayerCount').textContent = `${opponents.length} AI`;
      const handsList = document.getElementById('aiPeekHandsList');
      handsList.replaceChildren();

      opponents.forEach(player => {
        const handSection = document.createElement('section');
        handSection.className = 'ai-hand-peek__hand';

        const handHeader = document.createElement('div');
        handHeader.className = 'ai-hand-peek__hand-header';

        const name = document.createElement('strong');
        name.textContent = player.name;
        const cardCount = document.createElement('span');
        cardCount.textContent = `${player.hand.length} kartu`;
        handHeader.append(name, cardCount);

        const cards = document.createElement('div');
        cards.className = 'ai-hand-peek__cards';
        player.hand.forEach(card => {
          const cardFace = document.createElement('div');
          cardFace.className = `ai-hand-peek__card${card.isJoker ? ' is-joker' : ''}${['H', 'D'].includes(card.suit) ? ' is-red' : ''}`;
          cardFace.setAttribute('aria-label', formatCardShort(card));
          cardFace.title = formatCardShort(card);

          const rank = document.createElement('span');
          rank.textContent = card.isJoker ? 'JK' : card.rank;
          const suit = document.createElement('span');
          suit.textContent = card.isJoker ? '★' : getSuitObj(card.suit).symbol;
          cardFace.append(rank, suit);
          cards.append(cardFace);
        });

        handSection.append(handHeader, cards);
        handsList.append(handSection);
      });
    }

    function renderActionHUD() {
      const human = state.players[0];
      const isHumanTurn = Boolean(
        human && !state.isRoundOver && !state.isTransitioning &&
        state.currentTurnIndex === 0 && human.finishRank === null
      );
      const selectedCards = human
        ? human.hand.filter(card => state.selectedCardIds.has(card.id))
        : [];
      const selectedCheck = selectedCards.length > 0 && isHumanTurn
        ? validateMove(human, selectedCards)
        : { valid: false, reason: '' };
      const selectedKey = selectedCards.map(card => card.id).sort().join('|');
      const selectedIsLegal = state.cachedLegalMoves.some(move =>
        move.cards.map(card => card.id).sort().join('|') === selectedKey
      );
      const canPlay = isHumanTurn && selectedCheck.valid && selectedIsLegal;

      document.getElementById('humanCardCountBadge').textContent = `${human ? human.hand.length : 0} Kartu`;
      renderMobileHandPanel(human, isHumanTurn, selectedCards, canPlay);
      const fastForwardBtn = document.getElementById('fastForwardBtn');
      const canFastForward = Boolean(
        human &&
        human.finishRank === 1 &&
        !state.isRoundOver &&
        state.finishOrder.length < state.players.length
      );
      fastForwardBtn.classList.toggle('hidden', !canFastForward);
      fastForwardBtn.disabled = !canFastForward;

      const revealAIHandsBtn = document.getElementById('revealAIHandsBtn');
      const canPeekAIHands = Boolean(
        human &&
        human.finishRank === 1 &&
        !state.isRoundOver &&
        state.players.some(player => !player.isHuman && player.finishRank === null)
      );
      revealAIHandsBtn.classList.toggle('hidden', !canPeekAIHands);
      revealAIHandsBtn.setAttribute('aria-pressed', String(state.revealAIHands));
      revealAIHandsBtn.textContent = state.revealAIHands ? '🙈 Tutup kartu AI' : '👁 Intip kartu AI';
      renderAIHandPeekPanel(canPeekAIHands);

      const playableBadge = document.getElementById('playableCountBadge');
      playableBadge.textContent = `✨ ${state.cachedLegalMoves.length} Opsi Counter`;
      playableBadge.classList.toggle('hidden', !isHumanTurn || state.cachedLegalMoves.length === 0);

      const preview = document.getElementById('selectionPreviewBadge');
      if (!isHumanTurn) {
        preview.textContent = state.isRoundOver ? 'Ronde selesai' : 'Tunggu giliranmu';
      } else if (selectedCards.length > 0) {
        preview.textContent = selectedCheck.valid
          ? (selectedIsLegal ? selectedCheck.combo.label : 'Kombinasi ini tidak bisa dimainkan sekarang')
          : selectedCheck.reason;
      } else {
        preview.textContent = 'Pilih kartu di tangan 3D atau UI kartu';
      }

      document.getElementById('playBtn').disabled = !canPlay;
      const hasOpeningThrees = Boolean(
        human &&
        state.phase === 'OPENING_THREES' &&
        human.hand.some(card => card.rank === '3')
      );
      const mustOpenAfterPokerStop = Boolean(
        human &&
        state.pendingPokerStop &&
        state.pendingPokerStopOwnerId === human.id &&
        !state.tableCombo
      );
      document.getElementById('passBtn').disabled =
        !isHumanTurn || hasOpeningThrees || mustOpenAfterPokerStop;
      document.getElementById('hintBtn').disabled = !isHumanTurn || state.cachedLegalMoves.length === 0;
      document.getElementById('clearSelBtn').disabled = !isHumanTurn || selectedCards.length === 0;
    }

    function renderMobileHandPanel(human, isHumanTurn, selectedCards, canPlay) {
      const panel = document.getElementById('mobileHandPanel');
      const toggle = document.getElementById('mobileHandToggleBtn');
      const cards = document.getElementById('mobileHandCards');
      const canView = Boolean(human && human.hand.length > 0 && !state.isRoundOver && !state.isDealing);
      const isOpen = state.mobileHandOpen && canView;

      toggle.disabled = !canView;
      toggle.classList.toggle('is-open', isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.textContent = isOpen ? '🂠 Tutup kartu' : `🂠 Lihat kartu (${human ? human.hand.length : 0})`;
      panel.classList.toggle('hidden', !isOpen);
      panel.setAttribute('aria-hidden', String(!isOpen));
      if (!isOpen) return;

      document.getElementById('mobileHandCount').textContent = `${human.hand.length} kartu`;
      document.getElementById('mobileHandSelection').textContent = selectedCards.length
        ? `${selectedCards.length} dipilih`
        : isHumanTurn ? 'Pilih kartu' : 'Menunggu giliran';
      document.getElementById('playMobileHandBtn').disabled = !canPlay;
      document.getElementById('clearMobileHandBtn').disabled = !isHumanTurn || selectedCards.length === 0;
      const legalMoves = getMobileHandPreviewMoves(human, isHumanTurn);
      const playableIds = new Set(legalMoves.flatMap(move => move.cards.map(card => card.id)));
      const playableSignature = [...playableIds].sort().join(',');
      document.getElementById('sortHandNormalBtn').setAttribute(
        'aria-pressed',
        String(state.mobileHandSortMode === 'normal')
      );
      document.getElementById('sortHandComboBtn').setAttribute(
        'aria-pressed',
        String(state.mobileHandSortMode === 'combination')
      );

      const renderKey = `${human.hand.map(card => `${card.id}:${state.selectedCardIds.has(card.id) ? 1 : 0}`).join('|')}|${playableSignature}|${isHumanTurn}|${state.mobileHandSortMode}`;
      if (cards.dataset.renderKey === renderKey) return;
      cards.dataset.renderKey = renderKey;
      cards.replaceChildren();

      human.hand.forEach(card => {
        const selected = state.selectedCardIds.has(card.id);
        const isPlayable = playableIds.has(card.id);
        const cardButton = document.createElement('button');
        cardButton.type = 'button';
        cardButton.className = [
          'mobile-hand-card',
          selected ? 'is-selected' : '',
          isPlayable ? 'is-playable' : 'is-unplayable',
          card.isJoker || ['H', 'D'].includes(card.suit) ? 'is-red' : ''
        ].filter(Boolean).join(' ');
        cardButton.disabled = !isHumanTurn;
        cardButton.setAttribute(
          'aria-label',
          `${formatCardShort(card)}, ${isPlayable ? 'bisa dimainkan' : 'tidak legal'}${selected ? ', dipilih' : ''}`
        );
        cardButton.setAttribute('aria-pressed', String(selected));
        cardButton.title = formatCardShort(card);

        const rank = document.createElement('span');
        rank.textContent = card.isJoker ? 'JK' : card.rank;
        const suit = document.createElement('span');
        suit.textContent = card.isJoker ? '★' : getSuitObj(card.suit).symbol;
        cardButton.append(rank, suit);
        cardButton.addEventListener('click', () => toggleHuman3DCardSelection(card.id));
        cards.appendChild(cardButton);
      });
    }

    function getMobileHandPreviewMoves(human, isHumanTurn) {
      if (isHumanTurn) return state.cachedLegalMoves;

      const handKey = human.hand.map(card => card.id).sort().join(',');
      const tableKey = state.tableCombo
        ? [
            state.tableCombo.type,
            state.tableCombo.mainValue,
            state.tableCombo.secondaryValue,
            state.tableCombo.suitPower,
            state.tableCombo.cards.map(card => card.id).sort().join(',')
          ].join(':')
        : '';
      const key = [
        state.phase,
        handKey,
        tableKey,
        state.pokerStopActive,
        state.pendingPokerStop,
        state.pendingPokerStopOwnerId,
        state.firstMainLeadPending
      ].join('|');

      if (state.mobileHandPreviewKey !== key) {
        state.mobileHandPreviewKey = key;
        state.mobileHandPreviewMoves = generateAllLegalMoves(human);
      }
      return state.mobileHandPreviewMoves;
    }

    function sortHumanHand(mode) {
      const human = state.players[0];
      if (!human || human.hand.length === 0) return;

      state.mobileHandSortMode = mode;
      const normalOrder = sortCardsByRank(human.hand);
      let sortedHand = normalOrder;
      if (mode === 'combination') {
        const isHumanTurn = state.currentTurnIndex === 0 &&
          !state.isRoundOver &&
          !state.isTransitioning &&
          human.finishRank === null;
        const moves = [...getMobileHandPreviewMoves(human, isHumanTurn)];
        const typeOrder = {
          BOM: 0,
          POKER_STOP: 1,
          POLO_TIGAAN: 2,
          POLO_SERI: 3,
          TIGAAN: 4,
          SERI: 5,
          PAIR: 6,
          OPENING_THREE: 7,
          SINGLE: 8
        };
        moves.sort((a, b) =>
          b.cards.length - a.cards.length ||
          (typeOrder[a.combo.type] ?? 99) - (typeOrder[b.combo.type] ?? 99) ||
          (a.combo.mainValue ?? 0) - (b.combo.mainValue ?? 0) ||
          String(a.combo.label || a.combo.type).localeCompare(String(b.combo.label || b.combo.type))
        );

        const normalIndex = new Map(normalOrder.map((card, index) => [card.id, index]));
        const orderedIds = new Set();
        moves.forEach(move => {
          [...move.cards]
            .sort((a, b) => normalIndex.get(a.id) - normalIndex.get(b.id))
            .forEach(card => orderedIds.add(card.id));
        });
        sortedHand = [
          ...normalOrder.filter(card => orderedIds.has(card.id)),
          ...normalOrder.filter(card => !orderedIds.has(card.id))
        ];
      }

      const changed = sortedHand.some((card, index) => card.id !== human.hand[index].id);
      if (changed) {
        human.hand = sortedHand;
        sync3DSeatsAndHands();
      }
      renderAll();
    }

    function renderLog() {
      const list = document.getElementById('gameLogList');
      const count = document.getElementById('logCount');
      count.textContent = String(state.logs.length);
      list.replaceChildren();
      state.logs.slice(-80).forEach(entry => {
        const row = document.createElement('div');
        row.className = `rounded-lg px-2 py-1 ${
          entry.type === 'WIN' || entry.type === 'BOM' ? 'text-amber-200 bg-amber-950/30'
            : entry.type === 'PASS' ? 'text-slate-400'
              : entry.type === 'SYSTEM' ? 'text-sky-200'
                : 'text-slate-200'
        }`;
        row.textContent = entry.text;
        list.appendChild(row);
      });
      list.scrollTop = list.scrollHeight;
    }

    function addLog(text, type = 'SYSTEM') {
      state.logs.push({ text, type, time: Date.now() });
      renderLog();
    }

    function showToast(message, tone = 'emerald') {
      const toast = document.createElement('div');
      const tones = {
        emerald: 'border-emerald-400/60 bg-emerald-950/90 text-emerald-200',
        amber: 'border-amber-400/60 bg-amber-950/90 text-amber-200',
        rose: 'border-rose-400/60 bg-rose-950/90 text-rose-200'
      };
      toast.className = `animate-pop rounded-full border px-4 py-2 text-sm font-bold shadow-xl backdrop-blur-md ${tones[tone] || tones.emerald}`;
      toast.textContent = message;
      const container = document.getElementById('toastContainer');
      container.appendChild(toast);
      setTimeout(() => toast.remove(), 2600);
    }

    function updateMenuSettingsUI() {
      const playerCount = config.aiCount + 1;
      document.getElementById('totalPlayersLabel').textContent = `${playerCount} Pemain`;
      const deckSize = config.useJoker ? 53 : 52;
      const base = Math.floor(deckSize / playerCount);
      const remainder = deckSize % playerCount;
      const distribution = Array.from({ length: playerCount }, (_, index) => base + (index < remainder ? 1 : 0));
      document.getElementById('cardDistHint').textContent =
        `Pembagian acak ${deckSize} kartu ke ${playerCount} pemain: ${distribution.join(', ')} kartu.`;

      document.querySelectorAll('.ai-count-btn').forEach(button => {
        const active = Number(button.dataset.count) === config.aiCount;
        button.setAttribute('aria-pressed', String(active));
        button.className = `ai-count-btn py-2.5 rounded-full font-bold text-xs sm:text-sm border transition ${
          active
            ? 'border-2 border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-lg'
            : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-emerald-400/60'
        }`;
      });
      const jokerOnBtn = document.getElementById('jokerOnBtn');
      const jokerOffBtn = document.getElementById('jokerOffBtn');
      const opener3SBtn = document.getElementById('opener3SBtn');
      const openerWinnerBtn = document.getElementById('openerWinnerBtn');
      jokerOnBtn.setAttribute('aria-pressed', String(config.useJoker));
      jokerOffBtn.setAttribute('aria-pressed', String(!config.useJoker));
      opener3SBtn.setAttribute('aria-pressed', String(config.openerRule === '3S'));
      openerWinnerBtn.setAttribute('aria-pressed', String(config.openerRule === 'winner'));
      jokerOnBtn.className = config.useJoker
        ? 'py-2.5 px-3 rounded-full font-bold text-xs sm:text-sm border-2 border-amber-400 bg-amber-500/15 text-amber-300 flex items-center justify-center gap-2 transition'
        : 'py-2.5 px-3 rounded-full font-bold text-xs sm:text-sm border border-slate-700 bg-slate-800/70 text-slate-300 flex items-center justify-center gap-2 transition';
      jokerOffBtn.className = !config.useJoker
        ? 'py-2.5 px-3 rounded-full font-bold text-xs sm:text-sm border-2 border-amber-400 bg-amber-500/15 text-amber-300 flex items-center justify-center gap-2 transition'
        : 'py-2.5 px-3 rounded-full font-bold text-xs sm:text-sm border border-slate-700 bg-slate-800/70 text-slate-300 flex items-center justify-center gap-2 transition';
      opener3SBtn.className = config.openerRule === '3S'
        ? 'py-2.5 px-3 rounded-full font-semibold text-xs border-2 border-emerald-400 bg-emerald-500/20 text-emerald-300 transition'
        : 'py-2.5 px-3 rounded-full font-semibold text-xs border border-slate-700 bg-slate-800/70 text-slate-300 transition';
      openerWinnerBtn.className = config.openerRule === 'winner'
        ? 'py-2.5 px-3 rounded-full font-semibold text-xs border-2 border-emerald-400 bg-emerald-500/20 text-emerald-300 transition'
        : 'py-2.5 px-3 rounded-full font-semibold text-xs border border-slate-700 bg-slate-800/70 text-slate-300 transition';
    }

    function playHumanSelection() {
      const human = state.players[0];
      if (!human || state.currentTurnIndex !== 0 || state.isRoundOver || state.isTransitioning || human.finishRank !== null) return;
      const cards = human.hand.filter(card => state.selectedCardIds.has(card.id));
      const result = validateMove(human, cards);
      if (!result.valid) {
        showToast(result.reason, 'rose');
        return;
      }
      const key = cards.map(card => card.id).sort().join('|');
      if (!state.cachedLegalMoves.some(move => move.cards.map(card => card.id).sort().join('|') === key)) {
        showToast('Kombinasi ini tidak bisa dimainkan sekarang.', 'rose');
        return;
      }
      state.mobileHandOpen = false;
      executePlay(0, cards, result.combo);
    }

    function passHumanTurn() {
      const human = state.players[0];
      if (!human || state.currentTurnIndex !== 0 || state.isRoundOver || state.isTransitioning || human.finishRank !== null) return;
      if (state.phase === 'OPENING_THREES' && human.hand.some(card => card.rank === '3')) {
        showToast('Kamu masih punya angka 3 yang wajib dibuang.', 'rose');
        return;
      }
      state.selectedCardIds.clear();
      state.mobileHandOpen = false;
      updateHuman3DCardHighlights();
      executePass(0);
    }

    function clearHumanSelection() {
      state.selectedCardIds.clear();
      updateHuman3DCardHighlights();
      renderActionHUD();
    }

    function selectHintMove() {
      if (state.cachedLegalMoves.length === 0) return;
      const move = state.cachedLegalMoves[state.hintCycleIdx % state.cachedLegalMoves.length];
      state.hintCycleIdx += 1;
      state.selectedCardIds = new Set(move.cards.map(card => card.id));
      updateHuman3DCardHighlights();
      renderActionHUD();
    }

    function returnToMenu() {
      clearAllTimers();
      clear3DDealAnimation();
      state.roundOutcomePending = false;
      hideRoundOutcome();
      hideSpecialCutscene();
      state.isRoundOver = true;
      state.isTransitioning = false;
      state.isDealing = false;
      state.selectedCardIds.clear();
      state.mobileHandOpen = false;
      document.getElementById('roundResultModal').classList.add('hidden');
      document.getElementById('startMenu').classList.remove('hidden', 'is-leaving');
      if (threeState.renderer) threeState.renderer.domElement.tabIndex = -1;
      renderAll();
      document.getElementById('startGameBtn').focus();
    }

    function bindGameControls() {
      let rulesTrigger = null;
      const rulesModal = document.getElementById('rulesModal');
      const closeRules = () => {
        rulesModal.classList.add('hidden');
        if (rulesTrigger) rulesTrigger.focus();
      };
      const openRules = event => {
        rulesTrigger = event.currentTarget;
        rulesModal.classList.remove('hidden');
        document.getElementById('closeRulesBtn').focus();
      };

      document.getElementById('aiCountSelector').addEventListener('click', event => {
        const button = event.target.closest('.ai-count-btn');
        if (!button) return;
        const count = Number(button.dataset.count);
        if (Number.isInteger(count) && count >= 1 && count <= 3) {
          config.aiCount = count;
          updateMenuSettingsUI();
        }
      });
      document.getElementById('jokerOnBtn').addEventListener('click', () => {
        config.useJoker = true;
        updateMenuSettingsUI();
      });
      document.getElementById('jokerOffBtn').addEventListener('click', () => {
        config.useJoker = false;
        updateMenuSettingsUI();
      });
      document.getElementById('opener3SBtn').addEventListener('click', () => {
        config.openerRule = '3S';
        updateMenuSettingsUI();
      });
      document.getElementById('openerWinnerBtn').addEventListener('click', () => {
        config.openerRule = 'winner';
        updateMenuSettingsUI();
      });

      document.getElementById('openRulesFromMenuBtn').addEventListener('click', openRules);
      document.getElementById('inGameRulesBtn').addEventListener('click', openRules);
      document.getElementById('closeRulesBtn').addEventListener('click', closeRules);
      document.getElementById('rulesModal').addEventListener('click', event => {
        if (event.target.id === 'rulesModal') closeRules();
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !rulesModal.classList.contains('hidden')) {
          closeRules();
          return;
        }
        if (event.key === 'Escape' && state.mobileHandOpen) {
          state.mobileHandOpen = false;
          renderActionHUD();
          document.getElementById('mobileHandToggleBtn').focus();
          return;
        }
        const logPanel = document.getElementById('gameLogPanel');
        if (event.key === 'Escape' && !logPanel.classList.contains('hidden')) {
          logPanel.classList.add('hidden');
          logPanel.classList.remove('flex');
          document.getElementById('toggleLogBtn').setAttribute('aria-expanded', 'false');
          document.getElementById('toggleLogBtn').focus();
        }
      });

      document.getElementById('startGameBtn').addEventListener('click', event => {
        const startButton = event.currentTarget;
        if (startButton.disabled) return;

        const startMenu = document.getElementById('startMenu');
        startButton.disabled = true;
        startMenu.classList.add('is-leaving');
        state.lobbyTransitionTimer = setTimeout(() => {
          state.lobbyTransitionTimer = null;
          startButton.disabled = false;
          startMenu.classList.add('hidden');
          startMenu.classList.remove('is-leaving');
          document.getElementById('roundResultModal').classList.add('hidden');
          if (threeState.renderer) threeState.renderer.domElement.tabIndex = 0;
          startNewMatch();
        }, LOBBY_EXIT_DURATION_MS);
      });
      document.getElementById('playBtn').addEventListener('click', playHumanSelection);
      document.getElementById('mobileHandToggleBtn').addEventListener('click', () => {
        state.mobileHandOpen = !state.mobileHandOpen;
        renderActionHUD();
      });
      document.getElementById('closeMobileHandBtn').addEventListener('click', () => {
        state.mobileHandOpen = false;
        renderActionHUD();
        document.getElementById('mobileHandToggleBtn').focus();
      });
      document.getElementById('playMobileHandBtn').addEventListener('click', playHumanSelection);
      document.getElementById('clearMobileHandBtn').addEventListener('click', clearHumanSelection);
      document.getElementById('sortHandNormalBtn').addEventListener('click', () => sortHumanHand('normal'));
      document.getElementById('sortHandComboBtn').addEventListener('click', () => sortHumanHand('combination'));
      document.getElementById('passBtn').addEventListener('click', passHumanTurn);
      document.getElementById('fastForwardBtn').addEventListener('click', fastForwardRemainingAI);
      document.getElementById('revealAIHandsBtn').addEventListener('click', () => {
        const human = state.players[0];
        const canPeekAIHands = human &&
          human.finishRank === 1 &&
          !state.isRoundOver &&
          state.players.some(player => !player.isHuman && player.finishRank === null);
        if (!canPeekAIHands) return;
        state.revealAIHands = !state.revealAIHands;
        updateAIHandFaces();
        renderActionHUD();
      });
      document.getElementById('hintBtn').addEventListener('click', selectHintMove);
      document.getElementById('clearSelBtn').addEventListener('click', clearHumanSelection);

      document.getElementById('nextRoundBtn').addEventListener('click', () => {
        state.round += 1;
        document.getElementById('roundResultModal').classList.add('hidden');
        setupRound();
      });
      document.getElementById('backToMenuFromResultBtn').addEventListener('click', returnToMenu);
      document.getElementById('inGameMenuBtn').addEventListener('click', returnToMenu);
      document.getElementById('resetCamBtn').addEventListener('click', () => {
        threeState.camYaw = 0;
        threeState.camPitch = 0.64;
        threeState.camDist = getDefaultCameraDistance();
        updateCameraOrbit();
      });
      document.getElementById('toggleLogBtn').addEventListener('click', () => {
        const panel = document.getElementById('gameLogPanel');
        panel.classList.toggle('hidden');
        document.getElementById('gameLogPanel').classList.toggle('flex');
        document.getElementById('toggleLogBtn').setAttribute('aria-expanded', String(!panel.classList.contains('hidden')));
      });
      document.getElementById('closeLogPanelBtn').addEventListener('click', () => {
        document.getElementById('gameLogPanel').classList.add('hidden');
        document.getElementById('gameLogPanel').classList.remove('flex');
        document.getElementById('toggleLogBtn').setAttribute('aria-expanded', 'false');
        document.getElementById('toggleLogBtn').focus();
      });
    }

    updateMenuSettingsUI();
    bindGameControls();
    initThreeScene();
    renderAll();
