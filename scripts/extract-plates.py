import subprocess, pathlib
plates = [
    ("prototype/courtyard-final-frame", "prototype-assets/station-asym.jpg", "public/plates/station-asym.jpg"),
    ("prototype/caravan-final-frame", "prototype-assets/caravan-road-dunes.jpg", "public/plates/caravan-road-dunes.jpg"),
    ("prototype/caravan-final-frame", "prototype-assets/caravan-road-oasis.jpg", "public/plates/caravan-road-oasis.jpg"),
    ("prototype/caravan-final-frame", "prototype-assets/caravan-campsite.jpg", "public/plates/caravan-campsite.jpg"),
]
for branch, src, dest in plates:
    data = subprocess.check_output(["git", "show", f"{branch}:{src}"])
    out = pathlib.Path(dest)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    print(f"{dest}: {len(data)} bytes  magic={data[:3]!r}")
