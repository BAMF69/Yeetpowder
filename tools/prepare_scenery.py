"""Stage the reviewed arena scenery for production and write its provenance manifest.

Two families, both verified 2026-11-26 (docs/ASSET_LOG.md A-0019 and A-0026):
  * 17 original vinish.dev GLBs (CC BY 4.0): copied byte-for-byte, embedded attribution and clips retained.
  * 14 community remeshes: CC0 Meshy community listings (author, licence and, where the page shows it, the exact
    face count of the original download checked against the listing), remeshed on the project's Meshy account.
    The Shipping Container retry is a remesh of the vinish.dev "Shipping Container" (CC BY 4.0): it carries that
    credit and the change notice. Runtime copies get 1024 px JPEG base colour (512 px for the small drum; other maps 512 px) through
    tools/slim_glb.mjs, then their provenance is written into asset.copyright/asset.extras. Geometry, materials and
    node data are unchanged.

Usage: python tools/prepare_scenery.py          (re-create runtime copies and the manifest)
       python tools/prepare_scenery.py --check  (verify sources, runtime copies and the manifest; writes nothing)
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'docs/licenses/scenery-sources.json'
REVIEWED = '2026-11-26'
VINISH = ['industrial/industrial-mixer', 'industrial/belt-conveyor', 'industrial/portable-toilet', 'industrial/skip',
          'industrial/wooden-crate', 'industrial/cement-mixer', 'industrial/cyclone-dust-collector',
          'industrial/fuel-can', 'industrial/industrial-air-compressor', 'industrial/scaffold',
          'industrial/site-fence', 'industrial/steel-beams', 'industrial/supply-crate', 'industrial/wooden-pallet',
          'junkyard/oil-drum', 'island/crab', 'island/sea-turtle']
MESHY_TERMS = 'https://www.meshy.ai/terms-of-use'
CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/'
# name: (title, creator, listing, original download, listing faces or None when the page shows none, remesh task)
COMMUNITY = {
    'box-truck': ('box-truck-3d', 'MeshMint', 'https://www.meshy.ai/posts/019fb159-6051-7d69-b61a-6c41423455c2',
                  'Meshy_AI_box_truck_3d_20260729_image-to-3d-texture.glb', 632578, '01a21329-6ca4-7637-b6c3-11e88376e639'),
    'burned-out-truck': ('Burned Out Truck', 'danil.f7lipok', 'https://www.meshy.ai/posts/Burned-Out-Truck-01a00257-155b-76dd-b9a8-52e1ebef0e41',
                         'Meshy_AI_Burned_Out_Truck_1124082301_texture.glb', 1947578, '01a2134f-3609-76e1-addc-c8462daa2399'),
    'charred-car': ('Charred Car Remnant', 'dividebytube', 'https://www.meshy.ai/posts/019d2ad6-8159-7bca-82f2-e0945778d4c6',
                    'Meshy_AI_Charred_Car_Remnant_1124082215_texture.glb', 3883268, '01a2135c-9fcc-775d-8b96-f11fd63f102d'),
    'forklift-3000': ('Yellow Forklift', 'andrea.anastasi2', 'https://www.meshy.ai/posts/019c68c5-b0db-7b76-a01a-6495d343a327',
                      'Meshy_AI_Yellow_Forklift_20260216_texture.glb', 979152, '01a21124-fa4c-7094-a479-bcf01f33009e'),
    'fuel-drum': ('Rusted Fuel Drum', 'theanh75', 'https://www.meshy.ai/posts/019e8174-973c-7684-9503-84c429725629',
                  'Meshy_AI_Rusted_Fuel_Drum_20260601_texture.glb', 314768, '01a210fd-debd-74a9-8370-cabed599867c'),
    'granite-boulder': ('Cracked Granite Boulder', 'axx.s', 'https://www.meshy.ai/posts/019d55bb-e8b7-70d5-81b1-359081bf56ee',
                        'Meshy_AI_Cracked_Granite_Boulder_20260401_texture.glb', None, '01a2132a-8caa-766c-89e5-6efc446b557a'),
    'leaning-palm': ('Leaning Palm Tree', 'erick.estrada1531', 'https://www.meshy.ai/posts/019f91f8-ff82-7aaf-bb1b-63cf1a4af99a',
                     'Meshy_AI_Leaning_Palm_Tree_20260722_texture.glb', 8008, '01a212f3-d3bc-70f3-b125-445862466acb'),
    'rusty-car-stack': ('Rusty Car Stack', 'Xefero', 'https://www.meshy.ai/posts/019ee8e0-bd3e-772c-b697-4160bd7e6f28',
                        'Meshy_AI_Rusty_Car_Stack_20260621_texture.glb', 302997, '01a21329-5704-72cc-adae-591a4acfbab0'),
    'rusty-van': ('Rusty Van Model', 'venport', 'https://www.meshy.ai/posts/019b470d-295f-7638-ae24-45a2dfc44706',
                  'Meshy_AI_Rusty_Van_Model_20251215_texture.glb', 1369936, '01a2133b-de25-77ae-bdce-3b5d8a22ccb1'),
    'sea-stack': ('Towering Sea Stack', 'gamexgroup', 'https://www.meshy.ai/posts/019e46bc-018a-73a9-bb4f-72eac3e95d58',
                  'Meshy_AI_Towering_Sea_Stack_20260519_texture.glb', 15770, '01a2132a-9038-722a-89c2-22c9b4e64a92'),
    'stylized-palm': ('Stylized Low-Poly Palm', 'ey_gen', 'https://www.meshy.ai/posts/019604db-50e0-72cb-b154-0864af6b9e49',
                      'Meshy_AI_Generate_a_stylized_very_low_poly_palm_20250405_texture.glb', None, '01a21359-150c-7446-82a8-6e4d6e112e90'),
    'wrecked-car': ('wrecked_car_2', 'dividebytube', 'https://www.meshy.ai/posts/019d4064-a66e-7b40-b549-9e7d99a71962',
                    'Meshy_AI_wrecked_car_2_1124082230_texture.glb', 882140, '01a212f4-204f-7353-8420-4e78cb7f84cc'),
    'yellow-crane-6000': ('Yellow Giant Crane', 'danil.f7lipok', 'https://www.meshy.ai/posts/Yellow-Giant-Crane-01a09323-d2a0-76dd-ad7d-4e2600b7ca4e',
                          'Meshy_AI_Yellow_Giant_Crane_20260911_texture.glb', 1979110, '01a2134d-f48f-7041-b03a-ee51a02e8834'),
}
# 2026-12-06 additions: CC0 Meshy community models (BAMF69 confirmed the licence, 2026-12-06), remeshed in the
# Meshy web app (no API task id). Creator names and listing URLs were not supplied with the files: recorded as
# pending, to fill in from each listing before release. name: (title, original download, base colour px)
ADDITIONS = {
    'stone-brazier': ('A stone brazier standing on a small base', 'Meshy_AI_A_stone_brazier_standing_on_a_small_20261206_texture_remesh_tri.glb', 1024),
    'roman-aqueduct': ('Ruined Roman Aqueduct', 'Meshy_AI_Ruined_Roman_Aqueduct_20261206_texture_remesh_tri.glb', 1024),
    'metal-locker': ('Six Door Metal Locker', 'Meshy_AI_Six_Door_Metal_Locker_20261206_texture_remesh_tri.glb', 1024),
    'scrap-pile': ('Stylized large pile of scrap vehicles', 'Meshy_AI_stylized_large_pile_of_scrap_vehicles_20261206_texture_remesh_tri.glb', 1024),
    # 400 triangles with 28.5 MB of PNG maps: a small far-off bird needs no more than 256 px
    'seagull': ('Low Poly Seagull In Flight', 'Meshy_AI_Low_Poly_Seagull_In_Flight_20261206_texture_remesh_tri.glb', 256),
    'chimney-factory': ('Tall Brick Chimney Factory', 'Meshy_AI_Tall_Brick_Chimney_Factory_20261206_texture_remesh_tri.glb', 1024),
    'brick-factory': ('Old Brick Factory', 'Meshy_AI_Old_Brick_Factory_20261206_texture_remesh_tri.glb', 1024),
    'mixed-bed-tank': ('WSPWPM polished mixed bed 900x900x2100', 'Meshy_AI_WSPWPM抛光混床900x900x2100_20261205_texture_remesh_tri.glb', 1024),
    'samovar': ('Samovar', 'Meshy_AI_Samovar_20261205_texture_remesh_tri.glb', 1024),
    'fishing-boat': ('Harbor Lantern (fishing boat)', 'Meshy_AI_Harbor_Lantern_20261204_texture_remesh_tri.glb', 1024),
    'lighthouse': ('Ironwatch Lighthouse', 'Meshy_AI_Ironwatch_Lighthouse_20261206_texture.glb', 1024),
}
ADDITIONS_REVIEWED = '2026-12-06'
# 2026-12-12 junkyard batch (BAMF69 picked 15 of 20 staged models, branch codex/junkyard-assets 8cabcb3; CC0 Meshy community
# downloads, creators pending like the 2026-12-06 batch). Sources sit in JUNKYARD_DIR. Five of them are BAMF69's own
# remeshes (2026-12-12), and the gantry crane was decimated from 9,986 to 5,000 triangles in Blender 5.3 (Decimate
# modifier, collapse, UVs and material kept). name: (title, file in JUNKYARD_DIR, base colour px, how it was reduced)
JUNKYARD_DIR = 'junkyard-2026-12-12'
JUNKYARD_REVIEWED = '2026-12-12'
JUNKYARD = {
    'car-crusher': ('1987 Big MAC Car Crusher', 'Meshy_AI_1987_Big_MAC_Car_Crusher_20261212_texture_remesh_tri.glb', 1024, 'Meshy remesh (5,360 triangles)'),
    'lattice-tower': ('Crimson Lattice Tower', 'Meshy_AI_Crimson_Lattice_Tower_20261212_texture_remesh_tri.glb', 1024, 'Meshy remesh (5,930 triangles)'),
    'fenced-substation': ('Fenced Electrical Substation', 'Meshy_AI_Fenced_Electrical_Substation_20261212_texture_remesh_tri.glb', 1024, 'Meshy remesh (5,942 triangles)'),
    'grinder-station': ('Industrial Grinder Station', 'Meshy_AI_Industrial_Grinder_Station_20261212_texture_remesh_tri.glb', 1024, 'Meshy remesh (4,000 triangles)'),
    'rock-crusher': ('Industrial Rock Crusher', 'Meshy_AI_industrial_rock_crusher_3d_20261212_image-to-3d-texture_remesh_tri.glb', 1024, 'Meshy remesh (3,996 triangles)'),
    'sunken-containers': ('Low Poly Sunken Containers', 'Meshy_AI_Low_Poly_Sunken_Containers_20261212_texture.glb', 1024, 'not remeshed (2,975 triangles)'),
    'yellow-container': ('Rustic Yellow Container', 'Meshy_AI_Rustic_Yellow_Container_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (2,500 triangles)'),
    'recycling-shredder': ('Rusty Recycling Shredder', 'Meshy_AI_Rusty_Recycling_Shredder_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (2,000 triangles)'),
    'transformer-box': ('Weathered Transformer Station', 'Meshy_AI_Weathered_Transformer_Station_20261212_texture_remesh_tri.glb', 1024, 'Meshy remesh (2,950 triangles)'),
    'junk-container': ('Industrial Junkyard Container', 'Meshy_AI_Industrial_Junkyard_Container_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (2,474 triangles)'),
    'dumpster': ('Rusted Dumpster', 'Meshy_AI_Rusted_Dumpster_Sub_30K_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (1,500 triangles)'),
    'rusty-staircase': ('Rusty Staircase', 'Meshy_AI_Rusty_Staircase_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (1,500 triangles)'),
    'rubble-heap': ('Urban Ruins', 'Meshy_AI_Urban_Ruins_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (2,476 triangles)'),
    'metal-debris': ('Metal debris for loot', 'Meshy_AI_metal_debris_for_loot_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (1,486 triangles)'),
    'gantry-crane': ('Industrial Gantry Crane', 'Gantry_Crane_20261212_blender_decimated_5000.glb', 1024, 'decimated from 9,986 to 5,000 triangles in Blender 5.3 (Decimate, collapse; UVs and materials kept)'),
}
SOURCE_FILE = {name: f'{JUNKYARD_DIR}/{v[1]}' for name, v in JUNKYARD.items()}
# The same day's Coliseum batch (BAMF69's new assets, backups folder "coliseum"): four stone-coloured statues for the top of
# the outer wall, a Corinthian column, a banner and a bronze wall torch. Not remeshed here: BAMF69 delivered them at
# 1,000-2,500 triangles. Sources in COLISEUM_DIR; they share the JUNKYARD handling below.
COLISEUM_DIR = 'coliseum-2026-12-12'
COLISEUM = {
    'statue-legionary-a': ('Anachonic Roman Legionary 03 (stone statue)', 'Meshy_AI_Anachonic_Roman_Legionary_03_20261212_texture_remesh_tri_stone.glb', 1024, 'delivered at 2,458 triangles, recoloured as stone by BAMF69'),
    'statue-legionary-b': ('Anachonic Roman Legionary (stone statue)', 'Meshy_AI_Anachonicroman_Legionary_20261212_texture_remesh_tri_stone.glb', 1024, 'delivered at 2,490 triangles, recoloured as stone by BAMF69'),
    'statue-spartan': ('Anachonic Spartan Warrior (stone statue)', 'Meshy_AI_Anachonic_Spartan_Warrior_20261212_texture_remesh_tri_stone.glb', 1024, 'delivered at 2,478 triangles, recoloured as stone by BAMF69'),
    'statue-gladiator': ('Rocket Gladiator (stone statue)', 'Meshy_AI_Rocket_Gladiator_20261212_texture_remesh_tri_stone.glb', 1024, 'delivered at 2,416 triangles, recoloured as stone by BAMF69'),
    'banner-flag': ('Flag (red banner)', 'Meshy_AI_Flag_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (1,000 triangles)'),
    'bronze-torch': ('Greek Key Bronze Torch', 'Meshy_AI_Greek_Key_Bronze_Torch_20261212_texture_remesh_tri.glb', 1024, 'remeshed by BAMF69 (999 triangles)'),
    'marble-column': ('Corinthian column (Meshy "model")', 'Meshy_AI_model_20261212_texture.glb', 1024, 'not remeshed (1,056 triangles)'),
}
JUNKYARD.update(COLISEUM)
# The next day's Industrial Yard batch (BAMF69, backups folder "industrial"): twelve plants, furnaces, tanks and steel pieces, all
# remeshed by BAMF69 (2,400-7,500 triangles) and drawn as decor. Same handling as the junkyard batch.
INDUSTRIAL_DIR = 'industrial-2026-12-12'
_IND = 'Meshy_AI_%s_20261213_%s_remesh_tri.glb'
INDUSTRIAL = {
    'blast-furnace': ('Blast furnace 3D', _IND % ('blast_furnace_3d', 'image-to-3d-texture'), 1024, 'remeshed by BAMF69 (7,442 triangles)'),
    'brick-kiln-furnace': ('Brick Kiln Furnace', _IND % ('Brick_Kiln_Furnace', 'texture'), 1024, 'remeshed by BAMF69 (2,500 triangles)'),
    'brewery-tanks': ('Golden Brewery Tanks', _IND % ('Golden_Brewery_Tanks', 'texture'), 1024, 'remeshed by BAMF69 (2,428 triangles)'),
    'acid-roaster-plant': ('Industrial Acid Roaster Plant', _IND % ('Industrial_Acid_Roaster_Plant', 'image-to-3d-texture'), 1024, 'remeshed by BAMF69 (4,914 triangles)'),
    'industrial-factory': ('Industrial factory 3D', _IND % ('industrial_factory_3d', 'image-to-3d-texture'), 1024, 'remeshed by BAMF69 (7,284 triangles)'),
    'kiln-plant': ('Kiln Plant 3D Model', _IND % ('Kiln_Plant_3D_Model', 'image-to-3d-texture'), 1024, 'remeshed by BAMF69 (4,922 triangles)'),
    'rustbound-hoist': ('Rustbound Hoist', _IND % ('Rustbound_Hoist', 'texture'), 1024, 'remeshed by BAMF69 (2,498 triangles)'),
    'foundry-complex': ('Rusted Foundry Comple X', _IND % ('Rusted_Foundry_Comple_X', 'texture'), 1024, 'remeshed by BAMF69 (7,500 triangles)'),
    'outpost-platform': ('Rusted Outpost Platform', _IND % ('Rusted_Outpost_Platform', 'texture'), 1024, 'remeshed by BAMF69 (7,184 triangles)'),
    'industrial-walkway': ('Rusty Industrial Walkway', _IND % ('Rusty_Industrial_Walkway', 'texture'), 1024, 'remeshed by BAMF69 (3,980 triangles)'),
    'truss-gateway': ('Rusty Steel Truss Gateway', _IND % ('Rusty_Steel_Truss_Gateway', 'texture'), 1024, 'remeshed by BAMF69 (2,454 triangles)'),
    'rusty-watchtower': ('Rusty Watchtower', _IND % ('Rusty_Watchtower', 'texture'), 1024, 'remeshed by BAMF69 (7,500 triangles)'),
}
JUNKYARD.update(INDUSTRIAL)
SOURCE_FILE.update({name: f'{INDUSTRIAL_DIR}/{v[1]}' for name, v in INDUSTRIAL.items()})
SOURCE_FILE.update({name: f'{COLISEUM_DIR}/{v[1]}' for name, v in COLISEUM.items()})
CONTAINER_TASK = '01a2134c-c1d3-740b-aa90-cff9faabcd7c'
TEXTURE = {'fuel-drum': 512}  # ADDITIONS add theirs below
# metal/roughness and emissive maps: 512 px halves GPU memory per model with no visible loss at arena distances
SECONDARY = 512
for _name, (_t, _d, _px) in ADDITIONS.items():
    TEXTURE[_name] = _px
for _name, (_t, _d, _px, _how) in JUNKYARD.items():
    TEXTURE[_name] = _px


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_glb(data: bytes):
    if data[:4] != b'glTF':
        raise ValueError('GLB missing (fetch its Git LFS object)')
    length = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + length]), data[20 + length:]


def write_json_chunk(data: bytes, gltf) -> bytes:
    """Replace only the JSON chunk; the BIN chunk (geometry and textures) is kept byte for byte."""
    _, rest = read_glb(data)
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    body = struct.pack('<II', len(text), 0x4E4F534A) + text + rest
    return struct.pack('<III', 0x46546C67, 2, 12 + len(body)) + body


def triangles(gltf) -> int:
    total = 0
    for mesh in gltf.get('meshes', []):
        for p in mesh['primitives']:
            total += gltf['accessors'][p['indices'] if 'indices' in p else p['attributes']['POSITION']]['count'] // 3
    return total


def community_metadata(name: str):
    if name == 'shipping-container-2000':
        credit = ('"Shipping Container" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0; '
                  'remeshed to 1,161 triangles and texture-optimised for Yeetpowder')
        return credit, {'title': 'Shipping Container (remesh)', 'author': 'vinish.dev', 'license': 'CC BY 4.0',
                        'licenseUrl': 'https://creativecommons.org/licenses/by/4.0/', 'source': 'https://vinish.dev/free-3d-models/',
                        'credit': credit, 'modification': f'Meshy remesh task {CONTAINER_TASK}; base colour resized to 1024 px JPEG, other maps to {SECONDARY} px.'}
    if name in JUNKYARD:
        title, _, px, how = JUNKYARD[name]
        credit = f'"{title}" (Meshy community, creator pending), CC0 1.0'
        return credit, {'title': title, 'author': 'pending (Meshy community listing)', 'license': 'CC0 1.0', 'licenseUrl': CC0,
                        'source': 'https://www.meshy.ai/ (community listing URL pending)', 'credit': credit,
                        'modification': f'{how}; base colour resized to {px} px JPEG, other maps to {min(SECONDARY, px)} px.'}
    if name in ADDITIONS:
        title, _, px = ADDITIONS[name]
        credit = f'"{title}" (Meshy community, creator pending), CC0 1.0'
        remeshed = 'not remeshed' if name == 'lighthouse' else 'Meshy web-app remesh'
        return credit, {'title': title, 'author': 'pending (Meshy community listing)', 'license': 'CC0 1.0', 'licenseUrl': CC0,
                        'source': 'https://www.meshy.ai/ (community listing URL pending)', 'credit': credit,
                        'modification': f'{remeshed}; base colour resized to {px} px JPEG, other maps to {min(SECONDARY, px)} px.'}
    title, author, listing, _, _, task = COMMUNITY[name]
    credit = f'"{title}" by {author} (Meshy community, {listing}), CC0 1.0'
    return credit, {'title': title, 'author': author, 'license': 'CC0 1.0', 'licenseUrl': CC0, 'source': listing,
                    'credit': credit, 'modification': f'Meshy remesh task {task}; base colour resized to {TEXTURE.get(name, 1024)} px JPEG, other maps to {min(SECONDARY, TEXTURE.get(name, 1024))} px.'}


def stage_community(name: str, source: Path, target: Path) -> bytes:
    with tempfile.TemporaryDirectory() as tmp:
        slim = Path(tmp) / 'slim.glb'
        subprocess.run(['node', 'tools/slim_glb.mjs', str(source), str(slim), '--size', str(TEXTURE.get(name, 1024)),
                        '--secondary-size', str(SECONDARY), '--quality', '0.85'], cwd=ROOT, check=True, capture_output=True)
        data = slim.read_bytes()
    gltf, _ = read_glb(data)
    credit, extras = community_metadata(name)
    gltf['asset']['copyright'] = credit
    gltf['asset']['extras'] = {**gltf['asset'].get('extras', {}), **extras}
    out = write_json_chunk(data, gltf)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(out)
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true', help='verify only; write nothing')
    args = parser.parse_args()
    rows = []
    for name in VINISH:
        source = ROOT / f'assets_src/approved-art/vinish/{name}.glb'
        data = source.read_bytes()
        extras = read_glb(data)[0]['asset'].get('extras', {})
        if extras.get('author') != 'vinish.dev' or extras.get('license') != 'CC BY 4.0' or extras.get('source') != 'https://vinish.dev/free-3d-models/':
            raise ValueError(f'{source}: source/license must be reviewed before staging')
        target = ROOT / f'public/assets/models/scenery/vinish/{name}.glb'
        if not args.check:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        assert target.read_bytes() == data, f'{target}: runtime copy must equal the original'
        rows.append({'sourceFile': source.relative_to(ROOT).as_posix(), 'runtimeFile': target.relative_to(ROOT).as_posix(),
                     'bytes': len(data), 'sha256': digest(data), 'title': extras['title'], 'author': extras['author'],
                     'source': extras['source'], 'license': extras['license'], 'licenseUrl': extras['licenseUrl'],
                     'credit': read_glb(data)[0]['asset']['copyright'], 'triangles': triangles(read_glb(data)[0]),
                     'modification': 'Original file unchanged. Runtime placement, rotation, uniform scale and gameplay collider.'})
    for name in [*COMMUNITY, 'shipping-container-2000', *ADDITIONS, *JUNKYARD]:
        source = ROOT / f'assets_src/approved-art/scenery/{SOURCE_FILE.get(name, name + ".glb")}'
        target = ROOT / f'public/assets/models/scenery/community/{name}.glb'
        data = source.read_bytes()
        out = target.read_bytes() if args.check else stage_community(name, source, target)
        gltf = read_glb(out)[0]
        credit, extras = community_metadata(name)
        assert gltf['asset'].get('copyright') == credit, f'{target}: provenance metadata missing or stale'
        original = read_glb(data)[0]
        for field in ('meshes', 'nodes', 'accessors', 'materials'):
            assert gltf.get(field) == original.get(field), f'{target}: {field} changed'
        row = {'sourceFile': source.relative_to(ROOT).as_posix(), 'runtimeFile': target.relative_to(ROOT).as_posix(),
               'sourceBytes': len(data), 'sourceSha256': digest(data), 'bytes': len(out), 'sha256': digest(out),
               'title': extras['title'], 'author': extras['author'], 'source': extras['source'], 'license': extras['license'],
               'licenseUrl': extras['licenseUrl'], 'credit': credit, 'triangles': triangles(gltf),
               'modification': extras['modification'] + ' Geometry, materials and nodes unchanged; provenance written to asset metadata. Runtime placement, rotation, uniform scale and gameplay collider.'}
        if name in JUNKYARD:
            row.update({'aiAssisted': 'pre-generated', 'termsUrl': MESHY_TERMS, 'originalDownload': JUNKYARD[name][1],
                        'reviewed': JUNKYARD_REVIEWED,
                        'evidence': 'BAMF69 states every 2026-12-12 junkyard, Coliseum and industrial model is a CC0 Meshy community download; creator and listing URL to be recorded before release.'})
        elif name in ADDITIONS:
            row.update({'aiAssisted': 'pre-generated', 'termsUrl': MESHY_TERMS, 'originalDownload': ADDITIONS[name][1],
                        'reviewed': ADDITIONS_REVIEWED,
                        'evidence': 'BAMF69 states every 2026-12-06 model is a CC0 Meshy community download; creator and listing URL to be recorded before release.'})
        elif name in COMMUNITY:
            _, _, listing, download, faces, task = COMMUNITY[name]
            row.update({'aiAssisted': 'pre-generated', 'termsUrl': MESHY_TERMS, 'originalDownload': download,
                        'listingFaces': faces, 'remeshTask': task,
                        'evidence': 'Listing JSON-LD 3DModel licence is CC0 1.0 with this creator (checked 2026-11-26); original download name matches the listing title'
                                    + (f' and its {faces:,} faces match the listing' if faces else '; listing page shows no face count')
                                    + '; staged file equals the recorded remesh output (meshy-pilot task metadata).'})
        else:
            row.update({'aiAssisted': 'pre-generated', 'originalDownload': 'shipping-container.glb (vinish.dev original, embedded CC BY 4.0 metadata)',
                        'remeshTask': CONTAINER_TASK,
                        'evidence': 'Remesh input is the vinish.dev Shipping Container with embedded CC BY 4.0 attribution; staged file equals the recorded remesh output.'})
        rows.append(row)
    tank_path = 'public/assets/models/scenery/community/pressurized-tank.glb'
    tank_data = (ROOT / tank_path).read_bytes()
    tank = read_glb(tank_data)[0]
    rows.append({'runtimeFile': tank_path, 'bytes': len(tank_data), 'sha256': hashlib.sha256(tank_data).hexdigest(),
                 'triangles': triangles(tank), **tank['asset']['extras'], 'credit': tank['asset']['copyright']})
    manifest = {'reviewed': REVIEWED, 'publisherLicense': 'https://vinish.dev/free-3d-models/', 'communityTerms': MESHY_TERMS, 'assets': rows}
    if args.check:
        assert json.loads(MANIFEST.read_text(encoding='utf-8')) == manifest, 'docs/licenses/scenery-sources.json is stale'
    else:
        MANIFEST.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    total = sum(r['bytes'] for r in rows)
    print(f'{"Verified" if args.check else "Staged"} {len(rows)} scenery models ({len(VINISH)} vinish.dev originals, '
          f'{len(rows) - len(VINISH) - 1} community remeshes and 1 supplied model), {total:,} runtime bytes; credits and clips retained.')


if __name__ == '__main__':
    main()
