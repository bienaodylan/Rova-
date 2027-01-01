import bpy, math, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np
C={
 'rovia':dict(paint=(.72,.72,.715),coat=1,L=4.4,wb=2.95,W=.95,wheel=.39,sill=.25,
   belt=[(-2.20,.74),(-2.165,1.0),(-1.95,1.065),(-1.2,1.045),(0,1.005),(.85,.975),(1.45,.935),(1.92,.865),(2.13,.775),(2.2,.62)],
   roof=[(-2.02,1.07),(-1.72,1.31),(-1.1,1.49),(-.4,1.555),(.2,1.535),(.72,1.38),(1.56,.93)]),
 'berline':dict(paint=(.66,.66,.655),coat=1,L=4.75,wb=2.85,W=.93,wheel=.335,sill=.24,
   belt=[(-2.36,.70),(-2.28,.93),(-1.9,1.0),(-1.2,.995),(0,.955),(.85,.93),(1.5,.86),(2.05,.75),(2.3,.62),(2.38,.48)],
   roof=[(-1.78,.99),(-1.25,1.24),(-.75,1.39),(-.2,1.455),(.2,1.44),(.55,1.34),(1.18,.93)]),
 'suv':dict(paint=(.012,.013,.016),coat=1,L=4.65,wb=2.72,W=.95,wheel=.385,sill=.33,
   belt=[(-2.30,.80),(-2.25,1.08),(-1.9,1.13),(-1.2,1.12),(0,1.09),(.85,1.08),(1.5,1.04),(2.0,.96),(2.26,.82),(2.33,.62)],
   roof=[(-2.12,1.12),(-1.92,1.46),(-1.5,1.645),(-.9,1.695),(-.3,1.70),(.2,1.65),(.55,1.52),(1.12,1.08)]),
 'electrique':dict(paint=(.30,.30,.31),coat=1,L=4.2,wb=2.68,W=.91,wheel=.35,sill=.25,
   belt=[(-2.05,.74),(-2.02,.98),(-1.7,1.03),(-1.0,1.02),(0,.985),(.85,.97),(1.4,.93),(1.85,.82),(2.06,.68),(2.13,.52)],
   roof=[(-1.86,1.02),(-1.6,1.30),(-1.15,1.47),(-.5,1.545),(.1,1.53),(.55,1.40),(1.30,.95)]),
}
name=sys.argv[1]; out=sys.argv[2]; S=int(sys.argv[3]); P=C[name]
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
def mat(n,col,rough=.4,metal=0,coat=0,emit=None,es=0,trans=0):
    m=bpy.data.materials.new(n); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.04
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=es
    return m
paint=mat('paint',P['paint'],.32,.25,1); glass=mat('glass',(.012,.014,.017),.06,0,1); black=mat('black',(.012,.012,.013),.55)
tire=mat('tire',(.016,.016,.017),.75); rim=mat('rim',(.78,.79,.80),.28,.75); gloss=mat('gloss',(.008,.009,.01),.08,0,1); lamp=mat('lamp',(.9,.95,1),.1,0,1,(.93,.97,1),3.2); tail=mat('tail',(.4,.005,.01),.15,0,1,(1,.02,.02),.6); line=mat('line',(.01,.01,.01),.8); chrome=mat('chrome',(.7,.7,.72),.15,1)
def sm(pts):
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]; 
    from numpy import interp
    d=np.gradient(ys,xs)
    def f(x):
        if x<=xs[0]: return ys[0]
        if x>=xs[-1]: return ys[-1]
        i=np.searchsorted(xs,x)-1; h=xs[i+1]-xs[i]; t=(x-xs[i])/h
        return (2*t**3-3*t*t+1)*ys[i]+(t**3-2*t*t+t)*h*d[i]+(-2*t**3+3*t*t)*ys[i+1]+(t**3-t*t)*h*d[i+1]
    return f
belt=sm(P['belt']); roof=sm(P['roof']); X0=P['belt'][0][0]; X1=P['belt'][-1][0]; W=P['W']
def hw(x):  # demi-largeur vue de dessus : flancs tendus, coins arrondis
    t=(x-X0)/(X1-X0); e=min(t,1-t)
    k=1-(1-min(1,e/.105))**2.4*.23
    return W*k*(1-.035*max(0,(t-.5)*2)**2)
def mesh(nm,V,F,M,mi,sub=2,cre=None):
    me=bpy.data.meshes.new(nm); me.from_pydata(V,[],F); ob=bpy.data.objects.new(nm,me); sc.collection.objects.link(ob)
    for m in M: me.materials.append(m)
    for p,i in zip(me.polygons,mi): p.material_index=i; p.use_smooth=True
    return ob
# --- caisse
xs=sorted(set([X0,X0+.03,X0+.1,X0+.25]+list(np.linspace(X0+.45,X1-.45,16))+[X1-.25,X1-.1,X1-.03,X1]))
V=[];F=[];mi=[];n=0
for x in xs:
    w=hw(x); zb=belt(x); z0=P['sill']; t=(x-X0)/(X1-X0); up=.10*(max(0,.08-t)/.08+max(0,t-.92)/.08); z0+=up
    h=zb-z0; crown=.035 if x>P['roof'][-1][0]-.1 or x<P['roof'][0][0]+.1 else .0
    half=[(0,z0),(w*.80,z0),(w*.955,z0+.02),(w*.965,z0+.115),(w*.985,z0+.125),(w*.975,z0+h*.38),(w*.972,z0+h*.55),(w*1.0,z0+h*.76),(w*1.0,z0+h*.80),(w*.965,zb-.035),(w*.925,zb-.004),(w*.885,zb),(w*.60,zb+crown*.8),(0,zb+crown)]
    ring=[(y,z) for y,z in half]+[(-y,z) for y,z in half[-2:0:-1]]
    V+= [(x,y,z) for y,z in ring]; n=len(ring)
for i in range(len(xs)-1):
    for j in range(n):
        a=i*n+j;b=i*n+(j+1)%n; F.append((a,b,b+n,a+n)); mi.append(1 if min(j,n-1-j)<=2 else 0)

for base,rev in ((0,1),((len(xs)-1)*n,0)):
    hn=n//2
    def cap(f,m): F.append(tuple(base+k for k in (f[::-1] if rev else f))); mi.append(m)
    cap([0,1,n-1],1); cap([hn-1,hn,hn+1],0)
    for j in range(1,hn-1): cap([j,j+1,n-j-1,n-j],1 if j<=2 else 0)

body=mesh('body',V,F,[paint,black],mi)
m=body.modifiers.new('s','SUBSURF'); m.levels=m.render_levels=3
# --- passages de roue
xf=P['wb']/2+.02; xr=-P['wb']/2+.02; R=P['wheel']
bpy.context.view_layer.objects.active=body
for xw in (xf,xr):
    for s in (1,-1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=R+.055,depth=.5,location=(xw,s*(W-.10),R),rotation=(math.pi/2,0,0)); c=bpy.context.object; c.hide_render=True; c.hide_viewport=False
        c.data.materials.append(black)
        b=body.modifiers.new('b','BOOLEAN'); b.object=c; b.operation='DIFFERENCE'; b.solver='EXACT'; b.material_mode='TRANSFER'; c.display_type='WIRE'; c.hide_set(False)
# --- vitrage et toit
G=P['roof']; gx0,gx1=G[0][0],G[-1][0]; gxs=list(np.linspace(gx0,gx1,25))
V=[];F=[];mi=[]
rmax=max(z for _,z in G)
for x in gxs:
    zr=roof(x); zb=min(belt(x),zr)-.03; w=hw(x)*.885; f=max(0,min(1,(zr-zb)/(rmax-zb))); 
    wr=w*(1-.235*f); t=(x-gx0)/(gx1-gx0); pin=1-.16*max(0,(t-.72)/.28)**2-.13*max(0,(.18-t)/.18)**2
    w*=pin; wr*=pin
    half=[(w,zb),(w+(wr-w)*.50,zb+(zr-zb)*.52),(wr+.012,zb+(zr-zb)*.90),(wr*.955,zr-.012),(wr*.90,zr+.004),(wr*.45,zr+.026),(0,zr+.032)]
    ring=half+[(-y,z) for y,z in half[-2::-1]]; V+=[(x,y,z) for y,z in ring]; n=len(ring)
apex=[i for i,x in enumerate(gxs)]
def slope(i): 
    a=roof(gxs[i+1])-roof(gxs[i]); return a/(gxs[1]-gxs[0])
for i in range(len(gxs)-1):
    sl=slope(i); scr=sl<-.42 or sl>.40
    xm=(gxs[i]+gxs[i+1])/2; zr=roof(xm)
    for j in range(n-1):
        a=i*n+j; F.append((a,a+1,a+1+n,a+n)); k=min(j,n-2-j)
        if k<=1: g=1 if zr-belt(xm)>.10 else 0          # vitres laterales
        elif k<=2: g=0                                     # montants et pavillon
        else: g=1
        mi.append(g)
gh=mesh('gh',V,F,[paint,glass],mi); m=gh.modifiers.new('s','SUBSURF'); m.levels=m.render_levels=3
# --- surface pour poser les details
dg=bpy.context.evaluated_depsgraph_get()
def bvh(o): e=o.evaluated_get(dg); me=e.to_mesh(); return BVHTree.FromPolygons([v.co[:] for v in me.vertices],[p.vertices[:] for p in me.polygons])
B=bvh(body); H=bvh(gh)
def side(x,z,s=1,off=.002,T=(B,)):
    best=None
    for t in T:
        h=t.ray_cast(Vector((x,s*3,z)),Vector((0,-s,0)))
        if h[0] and (best is None or abs(h[0].y)>abs(best.y)): best=h[0]
    return best+Vector((0,s*off,0)) if best else None
def front(y,z,d=1,off=.004):
    h=B.ray_cast(Vector((d*4,y,z)),Vector((-d,0,0))); return h[0]+h[1]*off if h[0] else None
def tube(pts,r,m,flat=1,cyc=False):
    pts=[p for p in pts if p]; 
    if len(pts)<2: return
    cu=bpy.data.curves.new('c','CURVE'); cu.dimensions='3D'; cu.bevel_depth=r; cu.bevel_resolution=3; cu.use_fill_caps=True
    sp=cu.splines.new('POLY'); sp.points.add(len(pts)-1); sp.use_cyclic_u=cyc
    for q,p in zip(sp.points,pts): q.co=(*p,1)
    o=bpy.data.objects.new('c',cu); cu.materials.append(m); sc.collection.objects.link(o); return o
doors=[1.0,-.06,-1.02] if name!='electrique' else [.90,-.10,-1.0]
z0=P['sill']+.09
for s in (1,-1):
    for x in doors:
        tube([side(x+.06*math.sin((z-z0)*3),z,s,-.001) for z in np.linspace(z0,belt(x)-.03,30)],.0045,line)
    tube([side(x,z0,s,-.001) for x in np.linspace(doors[0],doors[2],40)],.0045,line)
    for x in (doors[1]+.20,doors[2]+.20):   # poignees
        z=belt(x)-.17; tube([side(x+k,z,s,.008) for k in np.linspace(-.075,.075,8)],.0075,line)
    # jonc de vitre et montant central
    tube([side(x,belt(x)+.012,s,.004,(H,)) for x in np.linspace(gx0+.28,gx1-.28,50)],.008,black)
    x=doors[1]-.02; tube([side(x-.05*k,belt(x)+.02+k*(roof(x)-belt(x)-.11),s,.001,(H,)) for k in np.linspace(0,1,14)],.021,black)
    # bas de caisse
    # retroviseur
    xm=gx1-.42; p=side(xm,belt(xm)+.05,s,.0,(H,B))
    bpy.ops.mesh.primitive_cube_add(size=1,location=(xm-.02,p.y+s*.15,belt(xm)+.10),rotation=(0,.10,s*.16)); o=bpy.context.object; o.scale=(.17,.23,.13)
    bv=o.modifiers.new('b','SUBSURF'); bv.levels=bv.render_levels=4; o.data.materials.append(paint); bpy.ops.object.shade_smooth()
    tube([Vector((xm,p.y-s*.03,belt(xm)+.03)),Vector((xm,p.y+s*.10,belt(xm)+.07))],.016,black)
    # phares et feux : bande qui suit la carrosserie
    if s==1:
        zl=.735
        def ray(ph,z,off):
            d=Vector((math.cos(ph),math.sin(ph)*.78,0)).normalized(); o0=Vector((X1-.75,0,z))
            h=B.ray_cast(o0+d*3,-d); return h[0]+h[1]*off
        ph=np.linspace(-1.02,1.02,120)
        rows=np.linspace(zl-.105,zl+.022,14); V=[tuple(ray(a,z,.0025)) for z in rows for a in ph]; m_=len(ph)
        F=[(k*m_+q,k*m_+q+1,(k+1)*m_+q+1,(k+1)*m_+q) for k in range(len(rows)-1) for q in range(m_-1)]
        mesh('band',V,F,[gloss],[0]*len(F))
        tube([ray(a,zl,.004) for a in ph],.0125,lamp)
    A=[]
    zt=belt(X0+.15)-.10
    for a in np.linspace(.25,.9,16):
        h=B.ray_cast(Vector((X0-1,s*W*a*.93,zt)),Vector((1,0,0)))
        if h[0]: A.append(h[0])
    tube(A+[p for p in [side(x,zt,s,0) for x in np.linspace(X0+.10,X0+.40,8)] if p],.017,tail)
# calandre basse, plaque
zg=P['sill']+.16
if name=='suv':
    for zz in np.linspace(zg+.19,zg+.31,3): tube([front(y,zz,1,.0) for y in np.linspace(-.46,.46,24)],.016,black)
p=front(0,zg+.09,1,.012); bpy.ops.mesh.primitive_cube_add(size=1,location=p); o=bpy.context.object; o.scale=(.012,.42,.085); o.data.materials.append(mat('pl',(.85,.85,.85),.4)); o.rotation_euler=(0,-.12,0)
# --- roues
def lathe(prof,x,y,s,m,N=128):
    V=[];F=[];n=len(prof)
    for i in range(N):
        a=2*math.pi*i/N
        V+=[(x+r*math.cos(a),y+s*d,R+r*math.sin(a)) for r,d in prof]
    for i in range(N):
        for j in range(n-1): a=i*n+j;b=((i+1)%N)*n+j; F.append((a,b,b+1,a+1))
    o=mesh('l',V,F,[m],[0]*len(F)); return o
def wheel(x,s):
    y=s*(W-(.165 if x>0 else .14)); q=R-.085
    lathe([(q,-.1),(q,.09),(q+.012,.108),(R-.03,.112),(R-.010,.100),(R,.075),(R,-.1)],x,y,s,tire)
    lathe([(q+.004,.085),(q+.002,.104),(q-.014,.106),(q-.020,.085),(q-.022,.0)],x,y,s,rim)
    lathe([(0,.03),(q-.01,.03)],x,y,s,gloss)
    K=5
    for k in range(K):
        a0=2*math.pi*k/K+.35
        for sg in (1,-1):   # branche double : deux lames qui s'ouvrent vers la jante
            pr=[(.055,.00),(.055,.30),(q-.012,.40),(q-.012,.17)]
            P2=[(rr*math.cos(a0+sg*t),rr*math.sin(a0+sg*t)) for rr,t in pr]
            V=[(x+u,y+s*d,R+v) for d in (.096,.045) for u,v in P2]
            F=[(0,1,2,3),(7,6,5,4)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)]
            o=mesh('sp',V,F,[rim],[0]*6)
            for p in o.data.polygons: p.use_smooth=False
            bv=o.modifiers.new('b','BEVEL'); bv.width=.006; bv.segments=3
    lathe([(0,.104),(.050,.104),(.062,.096),(.062,.04)],x,y,s,rim)
for x in (xf,xr):
    for s in (1,-1): wheel(x,s)
# --- studio
bpy.ops.mesh.primitive_plane_add(size=40); fl=bpy.context.object; fl.is_shadow_catcher=True
def area(loc,size,pw,tgt=(0,0,.6),sy=None):
    l=bpy.data.lights.new('a','AREA'); l.energy=pw; l.size=size; 
    if sy: l.shape='RECTANGLE'; l.size_y=sy
    o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(tgt)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); sc.collection.objects.link(o)
area((0,0,5.5),6,760,sy=2.6); area((1,8,4.6),7,520,sy=1.1); area((8.5,2,3.4),3.2,300,sy=1.0); area((-7,4,3),2,120)
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.9,.93,1,1); w.node_tree.nodes['Background'].inputs[1].default_value=.16
cam=bpy.data.cameras.new('c'); cam.lens=92; co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
a=math.radians(54); d=14.2; co.location=(math.cos(a)*d,math.sin(a)*d,2.35); co.rotation_euler=(Vector((.02,0,.72))-co.location).to_track_quat('-Z','Y').to_euler()
sc.render.engine='CYCLES'; sc.cycles.samples=S; sc.cycles.use_denoising=True; sc.render.film_transparent=True
sc.render.resolution_x=1200; sc.render.resolution_y=640; sc.render.resolution_percentage=100 if S>40 else 60
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.45
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=out
bpy.ops.render.render(write_still=True)
