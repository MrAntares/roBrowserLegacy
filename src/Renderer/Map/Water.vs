#version 300 es
precision highp float;

in vec3 aPosition;
in vec2 aTextureCoord;
in float aGround;
in float aDiagonal;

out vec2 vTextureCoord;

uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;

uniform float uWaveHeight;
uniform float uWavePitch;
uniform float uWavePhase;

// ClientSine: the sine table read at whole degrees
float clientSine(float degrees) {
    return sin(radians(trunc(degrees)));
}

// GroundGeometry::DrawWaterCell: the wave height at a diagonal (column + row)
float waveHeight(float diagonal) {
    return aPosition.y + clientSine(diagonal * uWavePitch + uWavePhase) * uWaveHeight;
}

void main(void) {
    // The cell's corners at x + y = d, d + 1, d + 2 take the waves of d - 1, d and d + 1
    float corner = (aPosition.x + aPosition.z) * 0.5 - aDiagonal;
    float middle = waveHeight(aDiagonal);

    // BuildWaterPrimitive: no water on the cell this frame when no ground corner is below the middle
    if (!(aGround > middle)) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vTextureCoord = aTextureCoord;
        return;
    }

    float height = waveHeight(aDiagonal + corner - 1.0);
    gl_Position   = uProjectionMat * uModelViewMat * vec4(aPosition.x, height, aPosition.z, 1.0);
    vTextureCoord = aTextureCoord;
}
