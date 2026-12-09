#version 300 es
precision highp float;

in vec2 vTextureCoord;  
in vec3 vColor;
in float vAlpha;  
in vec3 vWorldPos;
out vec4 fragColor;  
  
uniform sampler2D uDiffuse;  
  
uniform bool  uFogUse;  
uniform float uFogNear;  
uniform float uFogFar;  
uniform vec3  uFogColor;  
  
uniform vec3  uLightEnv;

// The client's alpha test (CRendererDX9::DrawQueues / DrawAlphaQueues), on the texture's 8-bit alpha:
// fragments under uAlphaRef go, or with uAlphaBelow only those under it stay (the two-pass queue's second pass).
// uAlphaOpaque: the opaque queue, drawn without blending.
uniform float uAlphaRef;
uniform bool  uAlphaBelow;
uniform bool  uAlphaOpaque;

// #include OccluderFade.glsl

void main(void) {
    vec4 textureSample = texture(uDiffuse, vTextureCoord.st);  
    float alpha8 = floor(textureSample.a * 255.0 + 0.5);
	if (alpha8 == 0.0 || (uAlphaBelow ? alpha8 >= uAlphaRef : alpha8 < uAlphaRef)) {
		discard;
	}
	if (uAlphaOpaque) {
		textureSample.a = 1.0;
	}  

    if (!occluderFade(vWorldPos, textureSample.a)) {
        discard;
    }
  
    textureSample.rgb *= vColor;
    textureSample.rgb *= clamp(uLightEnv, 0.0, 1.0);  
	// no RSM alpha: the client colours a model with its actor's alpha (C3dNode::Draw), 255 unless faded
	fragColor = textureSample;  
  
    if (uFogUse) {  
        float depth     = gl_FragCoord.z / gl_FragCoord.w;  
        float fogFactor = clamp((depth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);  
        fragColor    = mix(fragColor, vec4(uFogColor, fragColor.w), fogFactor);  
    } 
}