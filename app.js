(function () {
  const VIDEO_URLS = [
    "https://qiniu.idunker.com/tt/vr-do/1.mp4",
    "https://qiniu.idunker.com/tt/vr-do/2.mp4"
  ];
  const SKY_FRONT_Y = -90;
  const STAGE_FRONT_Y = 0;
  const VIDEO_SIZE = 2.25;

  AFRAME.registerComponent("sky-spinner", {
    schema: {
      enabled: { default: false },
      speed: { default: 4 }
    },

    tick: function (_time, delta) {
      if (!this.data.enabled) return;

      const rotation = this.el.getAttribute("rotation");
      rotation.y = (rotation.y + (this.data.speed * delta) / 1000) % 360;
      this.el.setAttribute("rotation", rotation);
    }
  });

  AFRAME.registerComponent("chroma-video", {
    schema: {
      video: { default: "#chroma-video" },
      keyColor: { type: "color", default: "#00ff00" },
      similarity: { default: 0.28 },
      smoothness: { default: 0.08 },
      spill: { default: 0.58 },
      edgeSmoothing: { default: 1.2 },
      alphaCutoff: { default: 0.015 }
    },

    init: function () {
      this.video = document.querySelector(this.data.video);
      this.createMaterial = this.createMaterial.bind(this);
      this.updateTexelSize = this.updateTexelSize.bind(this);

      if (this.video) {
        this.video.addEventListener("loadedmetadata", this.updateTexelSize);
        this.video.addEventListener("resize", this.updateTexelSize);
      }

      if (this.el.getObject3D("mesh")) {
        this.createMaterial();
      } else {
        this.el.addEventListener("object3dset", this.createMaterial);
      }
    },

    update: function () {
      if (!this.material) return;

      const color = new THREE.Color(this.data.keyColor);
      this.material.uniforms.keyColor.value.set(color.r, color.g, color.b);
      this.material.uniforms.similarity.value = this.data.similarity;
      this.material.uniforms.smoothness.value = this.data.smoothness;
      this.material.uniforms.spill.value = this.data.spill;
      this.material.uniforms.edgeSmoothing.value = this.data.edgeSmoothing;
      this.material.uniforms.alphaCutoff.value = this.data.alphaCutoff;
      this.updateTexelSize();
    },

    createMaterial: function () {
      const mesh = this.el.getObject3D("mesh");
      if (!mesh || !this.video || this.material) return;

      this.texture = new THREE.VideoTexture(this.video);
      this.texture.minFilter = THREE.LinearFilter;
      this.texture.magFilter = THREE.LinearFilter;
      this.texture.generateMipmaps = false;

      if ("SRGBColorSpace" in THREE) {
        this.texture.colorSpace = THREE.SRGBColorSpace;
      }

      const color = new THREE.Color(this.data.keyColor);
      this.material = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: this.texture },
          keyColor: { value: new THREE.Vector3(color.r, color.g, color.b) },
          similarity: { value: this.data.similarity },
          smoothness: { value: this.data.smoothness },
          spill: { value: this.data.spill },
          edgeSmoothing: { value: this.data.edgeSmoothing },
          alphaCutoff: { value: this.data.alphaCutoff },
          texelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) }
        },
        vertexShader: [
          "varying vec2 vUv;",
          "void main() {",
          "  vUv = uv;",
          "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
          "}"
        ].join("\n"),
        fragmentShader: [
          "uniform sampler2D map;",
          "uniform vec3 keyColor;",
          "uniform float similarity;",
          "uniform float smoothness;",
          "uniform float spill;",
          "uniform float edgeSmoothing;",
          "uniform float alphaCutoff;",
          "uniform vec2 texelSize;",
          "varying vec2 vUv;",
          "vec2 screenChroma(vec3 color) {",
          "  float total = max(color.r + color.g + color.b, 0.001);",
          "  return vec2(color.r / total, color.b / total);",
          "}",
          "float greenConfidence(vec3 color) {",
          "  float greenDominance = color.g - max(color.r, color.b);",
          "  return smoothstep(0.015, 0.09, greenDominance);",
          "}",
          "float matteAlpha(vec3 color) {",
          "  float chromaDistance = distance(screenChroma(color), screenChroma(keyColor));",
          "  float chromaAlpha = smoothstep(similarity, similarity + smoothness, chromaDistance);",
          "  return max(chromaAlpha, 1.0 - greenConfidence(color));",
          "}",
          "float sampleAlpha(vec2 uv) {",
          "  return matteAlpha(texture2D(map, clamp(uv, vec2(0.0), vec2(1.0))).rgb);",
          "}",
          "void main() {",
          "  vec4 videoColor = texture2D(map, vUv);",
          "  float alpha = matteAlpha(videoColor.rgb);",
          "  vec2 edgeOffset = texelSize * edgeSmoothing;",
          "  float softAlpha = (alpha * 2.0 + sampleAlpha(vUv + vec2(edgeOffset.x, 0.0)) + sampleAlpha(vUv - vec2(edgeOffset.x, 0.0)) + sampleAlpha(vUv + vec2(0.0, edgeOffset.y)) + sampleAlpha(vUv - vec2(0.0, edgeOffset.y))) / 6.0;",
          "  alpha = mix(alpha, softAlpha, smoothstep(0.05, 1.5, edgeSmoothing) * 0.55);",
          "  float chromaDistance = distance(screenChroma(videoColor.rgb), screenChroma(keyColor));",
          "  float greenExcess = max(videoColor.g - max(videoColor.r, videoColor.b), 0.0);",
          "  float spillMask = clamp((1.0 - chromaDistance / max(similarity + smoothness, 0.001)) * greenConfidence(videoColor.rgb) + (1.0 - alpha) * 0.65, 0.0, 1.0);",
          "  float neutralGreen = (videoColor.r + videoColor.b) * 0.5;",
          "  vec3 keyedColor = videoColor.rgb;",
          "  keyedColor.g = mix(videoColor.g, neutralGreen, spillMask * spill);",
          "  keyedColor.r += greenExcess * spillMask * spill * 0.06;",
          "  keyedColor.b += greenExcess * spillMask * spill * 0.12;",
          "  if (alpha < alphaCutoff) discard;",
          "  gl_FragColor = vec4(keyedColor, alpha * videoColor.a);",
          "}"
        ].join("\n"),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });

      mesh.material = this.material;
      this.updateTexelSize();
    },

    updateTexelSize: function () {
      if (!this.material || !this.video) return;

      const width = this.video.videoWidth || 1280;
      const height = this.video.videoHeight || 720;
      this.material.uniforms.texelSize.value.set(1 / width, 1 / height);
    },

    tick: function () {
      if (this.texture && this.video && this.video.readyState >= this.video.HAVE_CURRENT_DATA) {
        this.texture.needsUpdate = true;
        this.updateTexelSize();
      }
    },

    remove: function () {
      if (this.video) {
        this.video.removeEventListener("loadedmetadata", this.updateTexelSize);
        this.video.removeEventListener("resize", this.updateTexelSize);
      }

      if (this.texture) this.texture.dispose();
      if (this.material) this.material.dispose();
    }
  });

  function whenSceneLoaded(callback) {
    const scene = document.querySelector("a-scene");
    if (scene.hasLoaded) {
      callback();
      return;
    }

    scene.addEventListener("loaded", callback, { once: true });
  }

  whenSceneLoaded(function () {
    const scene = document.querySelector("a-scene");
    const camera = document.querySelector("#camera");
    const stage = document.querySelector("#stage");
    const sky = document.querySelector("#sky");
    const video = document.querySelector("#chroma-video");
    const videoPlane = document.querySelector("#video-plane");
    const playButton = document.querySelector("#side-play-button");

    let nextVideoIndex = 0;
    let playing = false;

    videoPlane.setAttribute("width", VIDEO_SIZE);
    videoPlane.setAttribute("height", VIDEO_SIZE);

    video.addEventListener("ended", function () {
      playing = false;
      video.pause();
      sky.setAttribute("sky-spinner", "enabled", true);

      if (nextVideoIndex === 0) {
        nextVideoIndex = 1;
        setButtonVisible(true);
      } else {
        setButtonVisible(false);
      }
    });
    video.addEventListener("loadeddata", showVideoPlane);
    video.addEventListener("playing", showVideoPlane);
    video.addEventListener("timeupdate", function () {
      if (playing) showVideoPlane();
    });

    playButton.addEventListener("click", function () {
      if (playing) return;
      playVideo(nextVideoIndex);
    });

    function setButtonVisible(visible) {
      playButton.classList.toggle("is-hidden", !visible);
      playButton.disabled = !visible;
    }

    function setEntityVisible(entity, visible) {
      const scale = visible ? 1 : 0.001;
      if (visible) {
        entity.removeAttribute("scale");
      }
      entity.object3D.scale.set(scale, scale, scale);
      entity.setAttribute("scale", { x: scale, y: scale, z: scale });
    }

    async function playVideo(index) {
      if (!VIDEO_URLS[index]) return;

      playing = true;
      setButtonVisible(false);
      sky.setAttribute("sky-spinner", "enabled", false);
      resetToFront();
      showVideoPlane();

      if (video.src !== VIDEO_URLS[index]) {
        video.src = VIDEO_URLS[index];
        video.load();
      }

      try {
        video.currentTime = 0;
      } catch (_error) {
        video.addEventListener("loadedmetadata", function resetTimeAfterLoad() {
          video.currentTime = 0;
        }, { once: true });
      }

      try {
        await video.play();
        showVideoPlane();
      } catch (error) {
        playing = false;
        setButtonVisible(true);
        console.warn("Video playback was blocked or failed.", error);
      }
    }

    function showVideoPlane() {
      setEntityVisible(videoPlane, true);
      requestAnimationFrame(function () {
        setEntityVisible(videoPlane, true);
      });
    }

    function resetToFront() {
      const lookControls = camera.components["look-controls"];

      if (!scene.is("vr-mode") && lookControls) {
        if (lookControls.pitchObject) lookControls.pitchObject.rotation.x = 0;
        if (lookControls.yawObject) lookControls.yawObject.rotation.y = 0;
        camera.setAttribute("rotation", "0 0 0");
        camera.object3D.updateMatrixWorld(true);
      }

      sky.setAttribute("rotation", { x: 0, y: SKY_FRONT_Y, z: 0 });
      stage.setAttribute("rotation", { x: 0, y: STAGE_FRONT_Y, z: 0 });
    }
  });
})();
