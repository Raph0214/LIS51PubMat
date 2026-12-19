"""Bake Blender's AgX / sRGB view using Blender's bundled Python modules.

Run with Blender 5.2 in background mode using --python tools/bake-agx.py.
The generated table is sampled in log2 scene-linear RGB.
"""
from pathlib import Path

import bpy
import numpy as np
import PyOpenColorIO as ocio

version = ".".join(str(part) for part in bpy.app.version[:2])
config_path = Path(bpy.app.binary_path).parent / version / "datafiles/colormanagement/config.ocio"
config = ocio.Config.CreateFromFile(str(config_path))
transform = ocio.DisplayViewTransform()
transform.setSrc(config.getColorSpace(ocio.ROLE_SCENE_LINEAR).getName())
transform.setDisplay("sRGB")
transform.setView("AgX")
processor = config.getProcessor(transform).getDefaultCPUProcessor()

size = 65
axis = np.exp2(np.linspace(-12, 8, size, dtype=np.float32))
blue, green, red = np.meshgrid(axis, axis, axis, indexing="ij")
rgb = np.ascontiguousarray(np.stack((red, green, blue), axis=-1), dtype=np.float32)
processor.applyRGB(rgb)
rgba = np.concatenate((rgb, np.ones((*rgb.shape[:-1], 1), dtype=np.float32)), axis=-1)
destination = Path(__file__).resolve().parents[1] / "src/assets/blender-agx-srgb.rgba16f"
destination.parent.mkdir(parents=True, exist_ok=True)
rgba.astype("<f2").tofile(destination)
print(f"Saved {destination}")
