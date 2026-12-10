# -*- coding: utf-8 -*-
"""Rebuild the Caravaner character end to end.

    blender --background --python blender/src/build_all.py

Body -> outfit -> rig -> export. The export step lives in blender/scripts and
writes the source .blend to assets/characters and the runtime .glb to public/models.
"""
import os
import runpy

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(os.path.dirname(HERE), "scripts")


def run(path):
    runpy.run_path(path, run_name="__main__")


for step in ("build_body.py", "build_outfit.py", "build_rig.py"):
    run(os.path.join(HERE, step))

run(os.path.join(SCRIPTS, "export_character.py"))

print("BUILD OK")
