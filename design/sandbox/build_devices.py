"""Build the two original studio props with Blender 4.1 or newer.

Run from the repository root:
  blender --background --python design/sandbox/build_devices.py

Profiles below are millimetres in display coordinates. Finished glTF models
use metres, +Y up, and +Z out of the screen. The planar DISPLAY object is the
live app aperture. Its center and object origin are (0, 0, 0) on both props.
"""

import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


SOURCE = Path(__file__).resolve().parent
MODELS = SOURCE.parents[1] / "public" / "models" / "sandbox"
PI = math.pi
IDENTITY = ((1, 0, 0), (0, 1, 0), (0, 0, 1))
REAR = ((-1, 0, 0), (0, 1, 0), (0, 0, -1))
RIGHT = ((0, 0, -1), (0, 1, 0), (1, 0, 0))
LEFT = ((0, 0, 1), (0, 1, 0), (-1, 0, 0))
BOTTOM = ((1, 0, 0), (0, 0, 1), (0, -1, 0))
ZERO = (0, 0, 0)


def transform(point, origin=ZERO, axes=IDENTITY):
    return tuple(origin[i] + sum(k * a[i] for k, a in zip(point, axes)) for i in range(3))


def blender(point):
    x, y, z = point
    return (x * .001, -z * .001, y * .001)


def section(name):
    global group
    group = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(group)


def material(name, rgb, metal=0, rough=.42, coat=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    p = mat.node_tree.nodes.get("Principled BSDF")
    for key, value in (("Base Color", (*rgb, 1)), ("Metallic", metal),
                       ("Roughness", rough), ("Coat Weight", coat),
                       ("Coat Roughness", max(.10, rough * .55))):
        p.inputs[key].default_value = value
    return mat


def palette():
    global titanium, bright, soft, glass, screen, rubber, steel, ink, coat, iris, pupil, flash, key, legend
    titanium = material("Satin titanium", (.34, .351, .353), .89, .29)
    bright = material("Diamond-cut polished edge", (.61, .65, .67), .97, .19)
    soft = material("Frosted graphite glass", (.071, .081, .084), .24, .37, .16)
    glass = material("Smoked cover glass", (.009, .0125, .016), .15, .19, .58)
    screen = material("Display aperture", (.006, .010, .012), 0, .26)
    rubber = material("Graphite elastomer", (.018, .022, .025), .03, .49)
    steel = material("Blackened steel", (.069, .078, .084), .83, .24)
    ink = material("Recess interior", (.0045, .006, .008), 0, .44)
    coat = material("Sapphire optics", (.0040, .0091, .0164), .32, .14, .62)
    iris = material("Internal lens coating", (.0038, .0049, .011), .24, .20, .40)
    pupil = material("Optical pupil", (.0018, .0020, .0032), .32, .19, .31)
    flash = material("Flash diffuser", (.73, .64, .44), .08, .35, .15)
    key = material("Microtextured keycaps", (.0095, .0112, .0122), .035, .46)
    legend = material("Laser-etched key legends", (.70, .73, .74), .12, .41)


def mesh(name, vertices, faces, mat, smooth=()):
    center = tuple(.5*(min(values)+max(values)) for values in zip(*vertices)) if name != "DISPLAY" else ZERO
    data = bpy.data.meshes.new(name)
    data.from_pydata([blender(tuple(value-offset for value,offset in zip(v,center))) for v in vertices], [], faces)
    data.materials.append(mat)
    for i in smooth:
        data.polygons[i].use_smooth = True
    data.update()
    obj = bpy.data.objects.new(name, data)
    obj.location = blender(center)
    group.objects.link(obj)
    return obj


def contour(width, height, radius, resolution=12, exponent=2):
    radius = min(radius, width * .49997, height * .49997)
    path = []
    for side, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(resolution + 1):
            angle = .5 * PI * (side + step / resolution)
            c, s = math.cos(angle), math.sin(angle)
            px = math.copysign(abs(c) ** (2 / exponent), c)
            py = math.copysign(abs(s) ** (2 / exponent), s)
            path.append((sx * (width / 2 - radius) + radius * px,
                         sy * (height / 2 - radius) + radius * py))
    return path


def loft(name, sections, mat, origin=ZERO, axes=IDENTITY, cap=True):
    n = len(sections[0][1])
    vertices = [transform((x, y, z), origin, axes) for z, loop in sections for x, y in loop]
    faces = [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j)
             for i in range(len(sections)-1) for j in range(n)]
    smooth = range(len(faces))
    if cap:
        faces.extend([tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))])
    return mesh(name, vertices, faces, mat, smooth)


def slab(name, width, height, radius, low, high, mat, origin=ZERO, axes=IDENTITY,
         bevel=.10, res=10, exponent=2):
    bevel = min(bevel, (high-low) * .46, radius * .8, width * .23, height * .23)
    bands = []
    for upward in (False, True):
        for i in range(4):
            theta = .5 * PI * (3-i if upward else i) / 3
            inset = bevel * (1-math.sin(theta))
            z = (high-bevel*(1-math.cos(theta))) if upward else low+bevel*(1-math.cos(theta))
            bands.append((z, contour(width-2*inset, height-2*inset, radius-inset, res, exponent)))
    return loft(name, bands, mat, origin, axes)


def plate(name, width, height, radius, z, mat, origin=ZERO, axes=IDENTITY, res=14, exponent=2):
    loop = contour(width, height, radius, res, exponent)
    vertices = [transform((x,y,z), origin, axes) for x,y in loop]
    return mesh(name, vertices, [tuple(range(len(loop)))], mat)


def disk(name, profile, mat, origin, axes=IDENTITY, sides=40):
    sections = [(z, [(r*math.cos(2*PI*i/sides), r*math.sin(2*PI*i/sides))
                     for i in range(sides)]) for z,r in profile]
    return loft(name, sections, mat, origin, axes)


def face_ring(name, outer, inner, z, mat, origin, axes, sides=48):
    verts = [transform((r*math.cos(2*PI*i/sides),r*math.sin(2*PI*i/sides),z),origin,axes)
             for r in (outer,inner) for i in range(sides)]
    faces=[(i,(i+1)%sides,sides+(i+1)%sides,sides+i) for i in range(sides)]
    return mesh(name,verts,faces,mat)


def phone():
    section("01 • Precision enclosure")
    slab("Continuous titanium rail", 71.5, 149.6, 12.25, -8.06, -.27, titanium,
         bevel=.90, res=22, exponent=2.35)
    slab("Front polished lip", 70.9, 149.0, 12.08, -.93, -.245, bright,
         bevel=.25, res=20, exponent=2.35)
    slab("Moulded black bezel", 70.37, 148.48, 11.92, -.69, -.094, rubber,
         bevel=.25, res=20, exponent=2.35)
    slab("Cover glass", 69.87, 147.96, 11.65, -.54,-.029, glass, bevel=.18, res=20, exponent=2.35)
    plate("DISPLAY",67.0,145.67,9.6,0,screen,res=24)
    plate("Receiver slot",12.4,.38,.18,-.021,ink,(0,73.43,0),res=6)
    slab("Frosted back panel",69.97,148.08,11.80,-8.25,-7.65,soft,
         bevel=.25,res=20,exponent=2.35)

    section("02 • Rail, controls and I/O")
    for sign, axes in ((-1,LEFT),(1,RIGHT)):
        for y in (-54,53):
            slab("Insulating seam",6.28,.79,.20,-.055,.035,rubber,
                 (sign*35.737,y,-4.12),axes,bevel=.03,res=3)
    for label,x,y,length,axes in (
            ("Action",-35.70,41.8,6.1,LEFT),("Volume up",-35.71,27.6,9.2,LEFT),
            ("Volume down",-35.71,14.4,9.2,LEFT),("Power",35.70,22.0,16.4,RIGHT)):
        start=(x,y,-4.1)
        slab(label+" seat",2.75,length+.57,1.26,-.09,.11,ink,start,axes,bevel=.05)
        slab(label+" button",2.29,length,1.1,.09,.77,titanium,start,axes,bevel=.18)
    slab("Camera control rim",3.18,13.8,1.55,-.03,.095,steel,(35.72,-38,-4.1),RIGHT,bevel=.04)
    slab("Sapphire camera control",2.78,13.25,1.34,.085,.132,glass,(35.72,-38,-4.1),RIGHT,bevel=.02)
    bottom=(0,-74.78,-4.18)
    slab("USB-C steel lip",9.22,3.00,1.45,-.08,.04,bright,bottom,BOTTOM,bevel=.025)
    plate("USB-C recess",8.60,2.50,1.22,.052,ink,bottom,BOTTOM)
    slab("USB-C tongue",5.63,.58,.27,.056,.12,steel,bottom,BOTTOM,bevel=.02)
    for i in range(12):
        plate("USB-C contact",.14,.17,.04,.125,flash,transform(((i-5.5)*.36,-.08,0),bottom,BOTTOM),BOTTOM,res=2)
    for x in (-8.2,8.2):
        start=transform((x,0,0),bottom,BOTTOM)
        disk("Fastener head",[(0,.66),(.068,.60)],steel,start,BOTTOM,20)
        disk("Five point recess",[(.069,.25),(.074,.25)],ink,start,BOTTOM,5)
    for sign in (-1,1):
        for i in range(5):
            start=transform((sign*(12.4+2.30*i),0,0),bottom,BOTTOM)
            disk("Speaker bore bevel",[(0,.80),(.046,.71)],steel,start,BOTTOM,24)
            disk("Acoustic cloth",[(.047,.625),(.051,.625)],ink,start,BOTTOM,24)

    section("03 • Rear optical assembly")
    island=(15.40,49.28,-8.20)
    slab("Camera plateau shoulder",34.80,36.27,8.2,-.16,1.72,soft,island,REAR,
         bevel=.75,res=16,exponent=2.4)
    slab("Camera plateau",33.70,35.13,7.85,1.30,1.89,soft,island,REAR,bevel=.24,res=16,exponent=2.4)
    for n,(x,y) in enumerate(((22.80,57.45),(22.80,41.18),(8.38,49.28)),1):
        start=(x,y,-8.20)
        disk(f"Lens {n} • barrel",[(1.73,7.45),(1.91,7.77),(2.12,7.82),(3.54,7.82),(3.77,7.59)],
             titanium,start,REAR,72)
        disk(f"Lens {n} • milled lip",[(3.64,7.69),(3.83,7.60),(3.95,7.40)],bright,start,REAR,72)
        disk(f"Lens {n} • glass perimeter",[(3.91,7.30),(4.028,7.07)],glass,start,REAR,72)
        face_ring(f"Lens {n} • retaining ring",6.83,6.41,4.038,steel,start,REAR)
        # The convex elements turn a narrow studio reflection through an arc.
        # A broad flat disk here reads like a painted target as the phone turns.
        disk(f"Lens {n} • optical element",[(4.029,6.12),(4.12,5.78),(4.26,5.18),
             (4.36,4.62),(4.43,4.08),(4.48,3.60)],coat,start,REAR,64)
        disk(f"Lens {n} • optical iris",[(4.47,3.60),(4.52,3.21),(4.56,2.68),(4.58,2.17)],
             iris,start,REAR,64)
        disk(f"Lens {n} • entrance pupil",[(4.576,2.18),(4.600,1.82),(4.626,1.12),(4.634,.38)],
             pupil,start,REAR,64)
    start=(7.47,60.9,-8.20)
    disk("True-tone flash surround",[(1.80,2.43),(2.03,2.29)],steel,start,REAR,36)
    disk("Flash diffuser",[(2.01,2.12),(2.09,2.04)],flash,start,REAR,36)
    for i in range(4):
        angle=PI*.25+PI*.5*i
        origin=transform((.77*math.cos(angle),.77*math.sin(angle),0),start,REAR)
        disk("Flash optic",[(2.10,.48),(2.12,.45)],legend,origin,REAR,18)
    for label,x,y,r in (("Depth scanner",7.5,37.78,2.19),("Rear microphone",3.59,40.42,.54)):
        start=(x,y,-8.20)
        disk(label+" trim",[(1.84,r+.28),(2.01,r+.12)],steel,start,REAR,32)
        disk(label,[(1.99,r),(2.036,r*.96)],glass,start,REAR,32)


PITCH = math.radians(15)
DECK = ((1,0,0), (0,math.sin(PITCH),-math.cos(PITCH)), (0,math.cos(PITCH),math.sin(PITCH)))
HINGE = (0,-100.1,-1.4)


def deck_at(x, y, z=0):
    return transform((x,y,z),HINGE,DECK)


def key_legend(text, x, y, size):
    curve=bpy.data.curves.new("Etch "+text,"FONT")
    curve.body=text
    curve.size=size
    curve.align_x="CENTER"
    curve.align_y="CENTER"
    curve.resolution_u=3
    obj=bpy.data.objects.new("Legend • "+text,curve)
    group.objects.link(obj)
    curve.materials.append(legend)
    columns=[blender(axis) for axis in DECK]
    matrix=Matrix(columns).transposed().to_4x4()
    matrix.translation=blender(deck_at(x,y,.63))
    obj.matrix_world=matrix


def laptop():
    section("01 • Display and hinge")
    lid_center=(0,-.81,0)
    slab("Machined lid",304.1,200.3,7.7,-3.65,-.25,titanium,lid_center,
         bevel=.72,res=16,exponent=2.35)
    slab("Diamond-cut lid edge",303.0,199.17,7.28,-.68,-.215,bright,lid_center,bevel=.17,res=15)
    slab("Silicone lid seal",302.57,198.72,7.08,-.54,-.103,rubber,lid_center,bevel=.17,res=15)
    slab("Display glass",301.4,197.58,6.64,-.38,-.035,glass,lid_center,bevel=.14,res=15)
    plate("DISPLAY",289.0,187.85,2.2,0,screen)
    cam=(0,96.18,-.030)
    disk("Camera collar",[(.002,1.00),(.019,.91)],steel,cam,IDENTITY,32)
    disk("FaceTime lens",[(.020,.71),(.027,.66)],coat,cam,IDENTITY,32)
    disk("FaceTime pupil",[(.028,.36),(.031,.34)],ink,cam,IDENTITY,20)

    section("02 • Unibody and underside")
    center=deck_at(0,-103.45)
    slab("Machined aluminum deck",304.1,214.84,10.42,-8.02,-.28,titanium,center,DECK,
         bevel=1.04,res=18,exponent=2.2)
    slab("Top machining chamfer",303.0,213.8,10.01,-.87,-.12,bright,center,DECK,bevel=.33,res=15)
    slab("Palm rest",302.35,213.16,9.81,-.59,0,titanium,center,DECK,bevel=.19,res=15)
    slab("Bottom service panel",300.5,211.4,9.52,-8.26,-7.23,titanium,center,DECK,bevel=.36,res=14)
    for x in (-124,124):
        for y in (-22,-185.4):
            disk("Foot", [(-9.25,7.11),(-8.95,8.03),(-8.02,8.05)],rubber,deck_at(x,y),DECK,32)
    for x in (-137,137):
        for y in (-16,-106,-195):
            disk("Bottom fastener",[(-8.29,1.06),(-8.24,1.17)],steel,deck_at(x,y),DECK,24)
    hinge_axes=((0,1,0),(0,0,1),(1,0,0))
    disk("Clutch cover",[(-100,2.86),(-99.7,3.22),(99.7,3.22),(100,2.86)],steel,HINGE,hinge_axes,48)
    for x in (-117,117):
        disk("Hinge sleeve",[(-16.2,2.94),(-15.8,3.35),(15.8,3.35),(16.2,2.94)],titanium,
             transform((x,0,0),HINGE),hinge_axes,40)
    slab("Display lift reveal",43.4,1.25,.59,-.018,.035,steel,deck_at(0,-209.84),DECK,bevel=.02)

    section("03 • Keys, palm rest and trackpad")
    slab("Keyboard well",272.75,101.44,5.14,.005,.087,steel,deck_at(0,-64.22),DECK,bevel=.035)
    slab("Keyboard recess",271.84,100.57,4.76,.089,.130,ink,deck_at(0,-64.22),DECK,bevel=.018)
    unit=17.82
    rows = [
        [("esc",1.4)]+[(f"F{i}",1.0) for i in range(1,13)]+[("touch",1.6)],
        [(v,1) for v in list("`1234567890-=")]+[("delete",2)],
        [("tab",1.5)]+[(v,1) for v in list("QWERTYUIOP[]")]+[("\\",1.5)],
        [("caps lock",1.8)]+[(v,1) for v in list("ASDFGHJKL;'")]+[("return",2.2)],
        [("shift",2.25)]+[(v,1) for v in list("ZXCVBNM,./")]+[("shift",2.75)],
        [("fn",1),("control",1),("option",1),("command",1.25),("",5.25),("command",1.25),
         ("option",1.25),("<",1),("arrows",1),(">",1)],
    ]
    for row,spec in enumerate(rows):
        x=-sum(units for _,units in spec)*unit/2
        y=-21.7-17.02*row
        for label,units in spec:
            width=units*unit-1.78
            cx=x+.5*units*unit
            x+=units*unit
            if label=="arrows":
                for delta,mark in ((3.66,"^"),(-3.66,"v")):
                    slab("Half-height arrow",width,6.3,1.25,.11,.60,key,deck_at(cx,y+delta),DECK,
                         bevel=.17,res=3)
                    key_legend(mark,cx,y+delta,3.33)
                continue
            slab("Key • "+(label or "space"),width,14.7 if row else 12.6,2.23,.12,.61,key,
                 deck_at(cx,y),DECK,bevel=.22,res=4)
            if label=="touch":
                disk("Touch ID surround",[(.619,5.13),(.638,4.96)],steel,deck_at(cx,y),DECK,32)
                disk("Touch ID sensor",[(.641,4.57),(.649,4.51)],key,deck_at(cx,y),DECK,32)
            elif label:
                key_legend(label,cx,y,4.3 if len(label)==1 else 2.9)
    track=deck_at(0,-161.5)
    slab("Trackpad cut line",121.38,75.16,4.25,.006,.068,steel,track,DECK,bevel=.027,res=10)
    slab("Glass force trackpad",120.74,74.52,3.96,.069,.10,titanium,track,DECK,bevel=.011,res=10)

    section("04 • Edge I/O")
    for sign,y,shape in ((-1,-29,"power"),(-1,-46,"usb"),(-1,-59,"usb"),(1,-59,"audio")):
        axes=(tuple(-sign*v for v in DECK[1]),DECK[2],(sign,0,0))
        seat=deck_at(sign*152.045,y,-4.1)
        if shape=="audio":
            disk("Audio jack rim",[(0,2.07),(.11,1.95)],bright,seat,axes,28)
            disk("Audio jack",[(.12,1.73),(.13,1.67)],ink,seat,axes,28)
        else:
            w,h=(14.2,3.52) if shape=="power" else (8.88,2.99)
            slab("Port facing",w,h,h*.47,-.08,.09,steel,seat,axes,bevel=.04,res=7)
            plate("Port recess",w-.49,h-.42,(h-.42)*.45,.093,ink,seat,axes,res=7)
            if shape=="power":
                for i in range(5):
                    disk("Charge pin",[(.094,.48),(.104,.43)],flash,transform(((i-2)*1.65,0,0),seat,axes),axes,14)
            else:
                plate("USB-C tongue",5.58,.57,.24,.102,steel,seat,axes,res=5)


def save_device(name):
    scene=bpy.context.scene
    bpy.context.view_layer.update()
    parts=[o for o in scene.objects if o.type in {"MESH","FONT"}]
    # Save the source at a useful product scale even on a fresh Blender install.
    focus = Vector(blender((0, -42, 70) if name == "laptop" else ZERO))
    for area in bpy.context.screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.clip_start = .0003
        space.overlay.show_floor = False
        space.overlay.show_axis_x = False
        space.overlay.show_axis_y = False
        space.overlay.show_cursor = False
        space.shading.color_type = "MATERIAL"
        space.region_3d.view_location = focus
        space.region_3d.view_distance = .54 if name == "laptop" else .21
        space.region_3d.view_rotation = Vector(blender((.29,.2,1))).to_track_quat("Z","Y")
        space.region_3d.view_perspective = "ORTHO"
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE/f"{name}.blend"),compress=True)

    # One draw per material keeps the small physical details economical.
    # The original Blender file retains separate, named editable components.
    batches={}
    graph=bpy.context.evaluated_depsgraph_get()
    for obj in parts:
        evaluated=obj.evaluated_get(graph)
        data=evaluated.to_mesh()
        mat=obj.data.materials[0]
        batch="DISPLAY" if obj.name=="DISPLAY" else mat.name
        vertices,faces,smooth,_=batches.setdefault(batch,([],[],[],mat))
        offset=len(vertices)
        vertices.extend([tuple(evaluated.matrix_world@v.co) for v in data.vertices])
        for face in data.polygons:
            if face.use_smooth:
                smooth.append(len(faces))
            faces.append([offset+i for i in face.vertices])
        evaluated.to_mesh_clear()
    for obj in parts:
        bpy.data.objects.remove(obj,do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for batch,(vertices,faces,smooth,mat) in batches.items():
        data=bpy.data.meshes.new(batch)
        data.from_pydata(vertices,[],faces)
        for i in smooth:
            data.polygons[i].use_smooth=True
        data.materials.append(mat)
        data.update()
        obj=bpy.data.objects.new(batch,data)
        scene.collection.objects.link(obj)
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(MODELS/f"{name}.glb"),export_format="GLB",
                              use_selection=True,export_yup=True,export_cameras=False,export_lights=False)


def build(name, factory):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system="METRIC"
    bpy.context.scene.unit_settings.length_unit="MILLIMETERS"
    palette()
    factory()
    save_device(name)


MODELS.mkdir(parents=True,exist_ok=True)
build("phone",phone)
build("laptop",laptop)
