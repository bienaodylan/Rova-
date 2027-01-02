import bpy, math, sys
from mathutils import Vector
import numpy as np
out=sys.argv[1]; S=int(sys.argv[2]); W=.95; R=.385; xf=1.34; xr=-1.32
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
def mat(n,col,rough=.4,metal=0,coat=0,emit=None,es=0,trans=0):
    m=bpy.data.materials.new(n); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.04
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=es
    return m
paint=mat('paint',(.74,.74,.735),.32,.25,1); glass=mat('glass',(.012,.014,.017),.06,0,1); black=mat('black',(.012,.012,.013),.55)
tire=mat('tire',(.016,.016,.017),.75); rim=mat('rim',(.78,.79,.80),.28,.75); gloss=mat('gloss',(.008,.009,.01),.08,0,1); lamp=mat('lamp',(.9,.95,1),.1,0,1,(.93,.97,1),3.2); tail=mat('tail',(.4,.005,.01),.15,0,1,(1,.02,.02),.6); green=mat('green',(.005,.045,.055),.25,0,1); line=mat('line',(.01,.01,.01),.8); chrome=mat('chrome',(.7,.7,.72),.15,1)
def mesh(nm,V,F,M,mi,sub=2,cre=None):
    me=bpy.data.meshes.new(nm); me.from_pydata(V,[],F); ob=bpy.data.objects.new(nm,me); sc.collection.objects.link(ob)
    for m in M: me.materials.append(m)
    for p,i in zip(me.polygons,mi): p.material_index=i; p.use_smooth=True
    return ob

Z0,Z1=.27,1.66; N=4.2
def ends(z):
    k=max(0,(z-.76)/(Z1-.76)); f=2.04-.74*k**1.5; r=-2.02+.26*k**1.8; b=W-.12*k**1.6
    if z<.55: f-=.05*((.55-z)/.28)**2
    rt,rb=.30,.12; d=0
    if z>Z1-rt: u=(z-Z1+rt)/rt; d=rt*(1-math.sqrt(max(0,1-u*u)))
    if z<Z0+rb: u=(Z0+rb-z)/rb; d=rb*.8*(1-math.sqrt(max(0,1-u*u)))
    return f-d,r+d,b-d
def outline(z,M=720):
    f,r,b=ends(z); c=(f+r)/2; a=(f-r)/2; th=np.linspace(0,2*math.pi,M*2+1)
    x=c+a*np.sign(np.cos(th))*np.abs(np.cos(th))**(2/N); y=b*np.sign(np.sin(th))*np.abs(np.sin(th))**(2/N)
    l=np.concatenate([[0],np.cumsum(np.hypot(np.diff(x),np.diff(y)))]); return x,y,l
REF=outline(.9)[2][-1]
cache={}
def P(s,z):
    k=round(z,5)
    if k not in cache: cache[k]=outline(z)
    x,y,l=cache[k]; q=(s/REF%1)*l[-1]; return Vector((np.interp(q,l,x),np.interp(q,l,y),z))
def Pn(s,z,o=0):
    p=P(s,z)
    if not o: return p
    n=(P(s+.004,z)-P(s-.004,z)).cross(P(s,min(Z1-.001,z+.004))-P(s,max(Z0+.001,z-.004))).normalized(); return p+n*o
# caisse
zs=[Z0+(Z1-Z0)*t for t in (1-np.cos(np.linspace(0,math.pi,90)))/2]; M=360; V=[];F=[];mi=[]
for z in zs: V+=[tuple(P(REF*i/M,z)) for i in range(M)]
top=V[-M:]; cx=np.mean([p[0] for p in top])
for t in np.linspace(.96,.02,24): V+=[(cx+(p[0]-cx)*t,p[1]*t,Z1+.035*(1-t*t)) for p in top]
L=len(V)//M
for k in range(L-1):
    for i in range(M): F.append((k*M+i,k*M+(i+1)%M,(k+1)*M+(i+1)%M,(k+1)*M+i)); mi.append(1 if k<len(zs)-1 and (zs[k]+zs[k+1])/2<.40 else 0)
F.append(tuple(range(M))[::-1]); mi.append(1); F.append(tuple((L-1)*M+i for i in range(M))); mi.append(0)
body=mesh('body',V,F,[paint,black],mi)
bpy.context.view_layer.objects.active=body
for xw in (xf,xr):
    for s in (1,-1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=128,radius=R+.05,depth=.56,location=(xw,s*(W-.12),R),rotation=(math.pi/2,0,0)); c=bpy.context.object; c.hide_render=True; c.data.materials.append(black)
        b=body.modifiers.new('b','BOOLEAN'); b.object=c; b.operation='DIFFERENCE'; b.solver='EXACT'; b.material_mode='TRANSFER'
def patch(s0,s1,z0,z1,r,m,o=.006,slant=0,nu=90,nv=60):
    V=[];F=[]
    for v in np.linspace(0,1,nv):
        z=z0+(z1-z0)*v; d=min(z-z0,z1-z); e=r-math.sqrt(max(0,r*r-(r-d)**2)) if d<r else 0
        a=s0+e+slant*(z-z0); b=s1-e
        V+=[tuple(Pn(a+(b-a)*u,z,o)) for u in np.linspace(0,1,nu)]
    F=[(k*nu+i,k*nu+i+1,(k+1)*nu+i+1,(k+1)*nu+i) for k in range(nv-1) for i in range(nu-1)]
    return mesh('p',V,F,[m],[0]*len(F))
def tube(pts,r,m,cyc=False):
    cu=bpy.data.curves.new('c','CURVE'); cu.dimensions='3D'; cu.bevel_depth=r; cu.bevel_resolution=4; cu.use_fill_caps=True
    sp=cu.splines.new('POLY'); sp.points.add(len(pts)-1); sp.use_cyclic_u=cyc
    for q,p in zip(sp.points,pts): q.co=(*p,1)
    o=bpy.data.objects.new('c',cu); cu.materials.append(m); sc.collection.objects.link(o)
def sx(x,z=1.1,sg=1):   # abscisse curviligne du point du flanc situe a x
    a=np.linspace(.3,REF/2-.3,900); v=[P(q,z).x for q in a]; q=float(np.interp(-x,[-t for t in v],a)); return q if sg>0 else REF-q
# une seule vitre noire, du pare-brise jusqu'a l'arriere
seam=mat('seam',(.10,.11,.12),.5)
q=sx(-1.60,1.2); patch(-q,q,.89,1.43,.20,glass,.006,nu=420)
for sg in (1,-1):
    a0=sx(-.02,.9,sg); tube([Pn(a0,z,-.001) for z in np.linspace(.43,.89,40)],.0045,line); tube([Pn(a0,z,.006) for z in np.linspace(.895,1.425,40)],.006,seam)
    a1=sx(.98,.9,sg); tube([Pn(a1,z,-.001) for z in np.linspace(.74,.89,16)],.0045,line); tube([Pn(a1,z,.006) for z in np.linspace(.895,1.425,40)],.006,seam)
    q0,q1=sorted((sx(.87,.9,sg),sx(-.87,.9,sg))); tube([Pn(v,.43,-.001) for v in np.linspace(q0,q1,80)],.0045,line)
    for a in (.16,-.20): tube([Pn(v,.79,.004) for v in np.linspace(sx(a+.07,.79,sg),sx(a-.07,.79,sg),10)],.009,line)
patch(REF/2-.60,REF/2+.60,.96,1.40,.16,glass)
# phares : deux anneaux ronds ; feux arriere : deux carres
for s in (-.60,.60):
    patch(s-.155,s+.155,.475,.785,.154,gloss,.004)
    tube([Pn(s+.118*math.cos(t),.63+.118*math.sin(t),.010) for t in np.linspace(0,2*math.pi,72,endpoint=False)],.019,lamp,True)
for s in (REF/2-.66,REF/2+.66): patch(s-.10,s+.10,.66,.86,.012,tail,.006)
patch(-.21,.21,.44,.54,.012,mat('pl',(.85,.85,.85),.4),.006)
# lanterne de toit
bpy.ops.mesh.primitive_cube_add(size=1,location=(.10,0,Z1+.075)); o=bpy.context.object; o.scale=(.18,.52,.115); bpy.ops.object.transform_apply(scale=True)
bv=o.modifiers.new('b','BEVEL'); bv.width=.056; bv.segments=10; o.data.materials.append(mat('lan',(.9,1,.97),.3,0,1,(.72,1,.93),1.5)); bpy.ops.object.shade_smooth()
for sg in (1,-1):
    p=Pn(sx(1.10,.97,sg),.97,.055); bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16,location=p); o=bpy.context.object; o.scale=(.085,.075,.05); o.data.materials.append(paint); bpy.ops.object.shade_smooth()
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
    lathe([(0,.112),(.10,.111),(.19,.107),(q-.052,.099),(q-.044,.090),(q-.044,.05)],x,y,s,paint)
    lathe([(0,.117),(.046,.116),(.054,.108)],x,y,s,green)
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
a=math.radians(52); d=15.4; co.location=(math.cos(a)*d,math.sin(a)*d,2.5); co.rotation_euler=(Vector((.0,0,.80))-co.location).to_track_quat('-Z','Y').to_euler()
sc.render.engine='CYCLES'; sc.cycles.samples=S; sc.cycles.use_denoising=True; sc.render.film_transparent=True
sc.render.resolution_x=1200; sc.render.resolution_y=640; sc.render.resolution_percentage=100 if S>40 else 60
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.view_settings.exposure=.45
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=out
bpy.ops.render.render(write_still=True)
