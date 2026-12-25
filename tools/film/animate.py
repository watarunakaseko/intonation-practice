"""Original cut-out animation. Coordinates are in a 960 x 540 design space."""
import io,sys,subprocess,json
from math import sin,cos,pi,exp
from functools import lru_cache
import cairocffi as ca
import cairosvg,qrcode
from PIL import Image,ImageFont,ImageDraw
from pathlib import Path
from practice import D, takes, song, parts
from timeline import titles as cues, closing

root=Path(__file__).resolve().parents[2]
data=json.loads((root/'docs/product.json').read_text())
url=data['appUrl']
ink='19314b'
paper='fff9ed'
skin='ffbd8c'
shade='db795a'
gold='ffbd40'
dark='934821'
white='ffffff'
sea='17656a'
hair='242b44'
red='ed6346'
def s(x):
    x=max(0,min(1,x))
    return x*x*(3-2*x)
def ramp(t,a,b):
    return s((t-a)/(b-a))
def hold(t,a,b,f=.32):
    return ramp(t,a,a+f)*ramp(t,b,b-f)
def local(x,y,r=0,z=1):
    c.save();c.translate(x,y);c.rotate(r);c.scale(z,z)
def end():c.restore()
@lru_cache(None)
def rgb(col):return tuple(i/255 for i in bytes.fromhex(col))
def color(k,a=1):
    if isinstance(k,str):c.set_source_rgba(*rgb(k),a)
    else:c.set_source(k)
def grad(x,y,X,Y,*cols):
    g=ca.LinearGradient(x,y,X,Y)
    for i,k in enumerate(cols):g.add_color_stop_rgb(i/(len(cols)-1),*rgb(k))
    return g
def box(k,x,y,w,h,a=1,r=0):
    color(k,a)
    if r:
        for i,(u,v) in enumerate([(x+w-r,y+r),(x+w-r,y+h-r),(x+r,y+h-r),(x+r,y+r)]):
            c.arc(u,v,r,(i-1)*pi/2,i*pi/2)
        c.close_path()
    else:c.rectangle(x,y,w,h)
    c.fill()
def oval(k,x,y,w,h,a=1,r=0):
    local(x,y,r);c.scale(w,h);c.arc(0,0,1,0,2*pi);color(k,a);c.fill();end()
def path(k,*pts,w=0,a=1):
    color(k,a);c.move_to(*pts[:2]);i=2
    while i<len(pts):
        if type(pts[i])==tuple:c.curve_to(*pts[i]);i+=1
        else:c.line_to(*pts[i:i+2]);i+=2
    if w:c.set_line_width(w);c.stroke()
    else:c.fill()
@lru_cache(None)
def asset(name,size=0):
    b=io.BytesIO()
    if name=='logo':cairosvg.svg2png(url=str(root/'logo.svg'),write_to=b,output_width=1510)
    elif name=='qr':qrcode.make(url,box_size=12,border=4).convert('RGB').save(b,'PNG')
    elif size:
        font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',size*2)
        x,y,X,Y=font.getbbox(name)
        im=Image.new('RGBA',(X-x+8,Y-y+8))
        ImageDraw.Draw(im).text((4-x,4-y),name,font=font,fill='white')
        im.save(b,'PNG')
    else:return ca.ImageSurface.create_from_png(str(D/(name+'.png')))
    b.seek(0)
    return ca.ImageSurface.create_from_png(b)
def pic(name,x,y,w=None,a=1,size=0,k=ink):
    im=asset(name,size)
    W=im.get_width();H=im.get_height()
    z=w/W if w else .5
    local(x-W*z/2,y-H*z/2,0,z)
    if size:
        color(k,a);c.mask_surface(im,0,0)
    else:c.set_source_surface(im);c.paint_with_alpha(a)
    end()
def room(t):
    box(grad(0,0,0,540,'90d7de','ffe8b7','e7ae79'),0,0,960,540)
    oval('fff8d7',780,123,105,105,.9)
    for i in range(12):
        x=(i*131-t*3)%1280-170
        oval(white,x,70+80*(i%3),90,13,.27)
    for i in range(34):
        x=i*32;h=38+67*sin(i*24)**2
        box('86b9ba',x,350-h,32,h,.54)
        box('ffecc2',x+7,358-h,12,8,.7)
    for i in range(85):
        x=i*13-35;y=338+33*sin(i*.37)+7*cos(i*3+t)
        oval(['649a8d','78b099','a7c17e'][i%3],x,y,33,41,.88)
    box('468187',0,358,960,182)
    for x in [26,413,819]:
        box('62888c',x,0,19,361)
        box(paper,x+16,0,7,361)
    box('faf1cc',0,347,960,11)
    box('265767',0,358,960,17)
    for x in range(0,980,25):box('295c65',x,375,4,165,.46)
    for x in (110,570,680):
        path('fff7ce',x,0,x+86,0,x-208,540,x-302,540,a=.17)
    for i in range(34):
        oval(paper,(i*57+t*7)%970,(i*113+sin(t+i)*9)%540,2,2,.6)
def head(t,blow,vocal,look,variant):
    # The mouth is the origin for the instrument and the jaw.
    h=[hair,'59363c','162d3b'][variant]
    if variant==0:
        local(-156,-65,.12*sin(4*t))
        path(h,0,0,(-74,-11,-46,124,-93,151),(-21,143,0,104,10,27))
        path('3c415e',-9,10,(-52,40,-21,96,-72,138),(-22,116,-16,80,-9,10))
        oval(red,0,0,13,22);end()
    path(skin,-141,-60,(-141,-157,-16,-144,-13,-71),-12,-49,4,-28,(-2,-21,-9,-24,-8,-15),-3,-5,-6,6,(-5,29,-11,38,-38,34),-91,25,-144,-22)
    path(shade,-133,-26,-73,17,-36,34,-104,35)
    path(h,-15,-124,(4,-109,2,-76,-4,-61),(-30,-70,-40,-84,-55,-99),(-52,-80,-47,-70,-40,-66),(-65,-76,-75,-83,-82,-94),(-79,-66,-92,-45,-100,-26),-112,-24,-107,8,-135,22,(-177,-9,-183,-67,-166,-104),(-142,-168,-47,-166,-15,-124))
    if variant==1:
        for j in range(7):oval(h,-156+j*22,-107-20*sin(j*.53),23,26)
    if variant==2:
        path(h,-154,-70,-99,-50,-87,28,-146,46,(-164,17,-174,-24,-154,-70))
    path('47506c',-157,-79,(-149,-130,-74,-161,-31,-131),(-107,-138,-129,-87,-157,-79),a=.7)
    path('fff2c1',-121,-140,(-80,-159,-20,-145,-5,-107),w=3)
    if not variant:
        for j in range(2):path(gold,-101-j*8,-90,-84-j*8,-72,w=5)
    oval(skin,-108,-22,19,23)
    path(shade,-118,-22,(-113,-39,-94,-24,-106,-14),w=4)
    oval('fa795f',-60,-11,19,9,.41)
    closed=max([hold(t,.7+i*3.17+variant,.91+i*3.17+variant,.09) for i in range(20)]+[hold(t,11.35,12.85),hold(t,35,36.9),hold(t,43.4,44.75)])
    path(h,-56,-65,(-47,-69-look*4,-37,-68,-30,-64),w=4)
    if closed<.87:
        y=-44+look*4
        oval(paper,-38,y,12,12*(1-closed))
        oval(ink,-34+variant*1.5,y,7,11*(1-closed))
        oval(white,-32,y-4,2.4,2.4)
    path(h,-54,-48+10*closed+look*4,(-47,-56+21*closed,-35,-58+21*closed,-26,-50+11*closed+look*4),w=3.7)
    if variant==1:box(ink,-56,-60,38,34,.22,9)
    if vocal>.03:
        oval('762f34',-9,1,9,2+12*vocal)
        oval('f67868',-10,1+7*vocal,6,3*vocal)
    elif blow>.7:
        oval(skin,-9,0,10,6);path('8d4340',-12,0,0,0,w=2)
    else:path('954039',-25,-3-5*hold(t,49.9,52),(-20,2,-12,3,-6,0),w=3)
def pipe(*xy,width=11):
    for col,offset,w in [(dark,0,width+3),(gold,0,width),('fff5a8',-width*.25,width*.29)]:
        local(0,offset);path(col,*xy,w=w);end()
def horn(slide):
    # Tenor trombone in profile. The outer slide moves independently.
    pipe(86,40,105,40,105,-36,-101,-36,(-160,-36,-160,-81,-107,-81),161,-81)
    box('b57842',-107,-90,32,55,1,10)
    oval('fdd876',-91,-62,11,16)
    pipe(0,0,321,0,width=8)
    pipe(87,40,321,40,width=8)
    pipe(117+slide,0,369+slide,0,(397+slide,0,397+slide,40,369+slide,40),117+slide,40)
    pipe(61,0,61,40,width=8)
    pipe(131+slide,0,131+slide,40,width=8)
    path(grad(0,-129,0,-31,'ffdb66','f6a621','fff497','eb8b1a','9c401d'),105,-88,(174,-88,203,-97,232,-137),232,-25,(204,-64,169,-74,105,-74))
    oval(gold,232,-81,15,57)
    oval(dark,234,-81,11,51)
    oval('602d27',231,-81,7,38)
    path('fff7b4',139,-85,(181,-86,205,-92,225,-108),w=3)
    path('d6e2dc',0,-9,9,-9,21,-4,29,-4,29,4,21,4,9,9,0,9)
    box(white,0,-9,5,18,1,2)
def player(t,variant=0):
    coat=[sea,'b64a3e','366693'][variant]
    light=['318b89','eb7451','6598ae'][variant]
    breath=max(hold(t,a,a+1.05,.47) for a in [4,12.84,16.45,26.18,34,38.18,46.6,51.38])
    blow=max(hold(t,a,b,.62) for a,b in [(4,8.8),(12.48,16.5),(16.24,21.6),(25.88,32.33),(37.84,42.42),(46.3,50.24),(51.12,55.8)])
    if 50<=t<51.1:blow=0
    if variant:blow=hold(t,51.04+variant*.07,55.86,.71)
    look=max(hold(t,a,b) for a,b in [(2,4),(9,11.48),(21.5,26),(32,34.4),(42,43.7),(44.56,46.65)])
    pulse=hold(t,21.8,31.92)*cos((t-22.2)*2*pi/.6)
    nod=hold(t,45.18,45.93,.34)+hold(t,50.66+.16*variant,51.35+.16*variant,.32)
    vocal=max(hold(t,song+k,song+k+d,.08) for k,d,n in parts)
    slide=max(hold(t,a+.5,a+1.2,.10) for a in takes)*[71,0,190][variant]
    sway=sin(3*t+variant)
    x=352+6*sway+10*nod;y=224+4*sin(t*4)+6*pulse+12*nod-8*breath
    r=.17*look+.16*nod+.024*sway-.095*hold(t,50,51.3)
    angle=.06+.51*(1-blow)+.018*sway
    X=x+99*(1-blow);Y=y+175*(1-blow)+18*sin(t*2)*(1-blow)
    def target(q,v):
        return X+q*cos(angle)-v*sin(angle),Y+q*sin(angle)+v*cos(angle)
    local(0,4*sway-8*breath)
    path(coat,113,913,128,359,(130,309,189,303,217,260),266,261,(296,324,338,314,351,424),353,910)
    path(ink,137,421,246,392,333,910,113,912,a=.25)
    path(skin,212,166,272,174,267,285,284,307,263,361,196,303,217,277)
    path(shade,214,206,272,222,269,277,215,252)
    path(paper,193,283,262,330,278,288,299,318,276,389,181,311)
    path(light,191,282,253,337,228,355,164,302)
    path(red,247,342,269,335,286,353,272,360,289,403,264,396,257,357,239,360)
    path(paper,180,305,222,341,w=4)
    end()
    local(X,Y,angle);horn(slide);end()
    local(x,y,r);head(t,blow,max(vocal,breath*.48),look,variant);end()
    for far in [True,False]:
        q=61 if far else 131+slide
        u,v=target(q,19)
        ax,ay=(297,343) if far else (181,354)
        # Elbow follows a two-link chain to the corresponding brace.
        dx,dy=u-ax,v-ay;d=(dx*dx+dy*dy)**.5
        h=max(0,(155 if far else 213)**2-d*d/4)**.5
        ex,ey=ax+dx*.5-dy*h/d,ay+dy*.5+dx*h/d
        ex+=10;ey-=5
        col=shade if far else skin
        path(shade,ex,ey+3,u-4,v+4,w=40)
        path(col,ex,ey,u-4,v,w=37)
        path(coat if far else light,ax,ay,ex,ey,w=86 if not far else 66)
        path(ink,ax-22,ay+16,ex-18,ey+14,w=28,a=.14)
        path(paper,ex-22,ey+18,ex+12,ey-19,w=8)
        local(X,Y,angle)
        oval(col,q-8,21,17,21)
        for j in range(3):
            path('b95a46',q-6,10+10*j,q+7-j,10+10*j,w=11)
            path(col,q-8,9+10*j,q+7-j,9+10*j,w=9)
        path(col,q-13,18,q-7,3,q+1,1,w=10)
        end()
def score():
    for i in range(5):path(ink,18,0+i*13,300,0+i*13,w=1.6)
    path(ink,30,16,(29,-6,64,-4,49,23),(45,31,36,36,26,40),(41,29,49,6,39,5),(34,4,29,8,30,16))
    oval(ink,34,14,5,5)
    for i in [-6,6]:oval(ink,58,13+i,2,2)
    for x,y in [(71,39),(85,19.5)]:
        path(ink,x,y-20,x,y+5,(x+17,y-3,x+5,y-10,x,y),w=2)
    for j in range(3):
        x=133+j*61;y=-6.5-(j%2)*6.5
        if j==1:path(ink,x-13,y,x+13,y,w=1.6)
        oval(ink,x,y,9,6,r=-.32)
        if j==2:oval(paper,x,y,6,3,r=-.32)
        path(ink,x-8,y+3,x-8,y+43,w=2)
    for x,w in [(289,2),(297,5)]:path(ink,x,0,x,52,w=w)
def opening(t):
    box(grad(0,0,960,500,'b56b48','ffc581','c97b52'),0,0,960,540)
    for i in range(12):box('683c3b',0,i*58,960,3,.21)
    for i in (82,362,422):path('fffaca',i,0,i+100,0,i-238,540,i-338,540,a=.23)
    local(482,266,-.06,1+.035*t)
    box(ink,-333,-188,671,395,.28,13)
    box(sea,-330,-198,660,396,1,13)
    box(paper,-315,-181,630,360,1,7)
    local(0,-35);score();end()
    path(ink,-252,-63,-161,-63,w=5)
    for j in range(3):box(ink,-252,-33+14*j,154-27*j,4,.2)
    u=ramp(t,.45,2.24);p=314*cos(pi*u);y=-65*sin(pi*u)
    path(sea if u<.5 else 'f7e8cd',0,-182,p,-182+y,p,180+y,0,180)
    path(ink,0,-181,0,180,w=4,a=.2)
    if u<.48:
        for i in range(4):path(gold,0,-115+i*12,p,-115+i*12+y,w=3)
    local(p+56-115*u,94+y+176*ramp(t,2,2.75),.48-1.15*u)
    path(shade,35,238,0,4,w=90)
    oval(skin,0,4,48,69)
    for i in range(4):
        path(shade,i*20-32,-17,i*21-35,-69-20*sin(i),w=21)
        path(skin,i*20-33,-17,i*21-36,-68-20*sin(i),w=18)
    path(skin,-22,28,-72,-27,w=28)
    path('318b89',12,98,41,239,w=120);end()
    end()

def tap(t):
    # Close-up of the right hand keeping time on the tabletop.
    box(grad(0,0,0,540,'ffdda4','df8f58'),0,0,960,540)
    for i in range(6):box('b36d52',0,92*i,960,4,.38)
    local(611,246,-.17)
    box(paper,-30,-99,399,289,1,8)
    local(0,-30);score();end();end()
    f=((t-22.2)/.6)%1;lift=sin(pi*f)**1.5
    oval(ink,329,383,252,31,.14)
    path(skin,-40,419,254,291,(319,259,350,271,408,302),380,373,276,374,0,534)
    for j in [3,2,1,0]:
        local(353-j*10,304+j*10,-lift*(.89 if j==3 else .09))
        path(shade,0,0,98-j*3,-18,189-j*24,65-j*6,w=41)
        path(skin,0,-3,98-j*3,-21,189-j*24,62-j*6,w=37)
        oval('ffdab0',180-j*24,51-j*6,15,9,r=.7);end()
    path(skin,287,348,339,354,413,388,w=44)
    path(sea,-20,483,177,375,w=174)
    path(paper,128,305,197,449,w=12)
def panel(name,x,y,w,h):
    box(ink,x-w/2-11,y-h/2-5,w+22,h+22,.18,19)
    box(white,x-w/2-10,y-h/2-10,w+20,h+20,1,18)
    pic(name,x,y,w)
def caption(t):
    for a,b,title in cues:
        if a<=t<b:
            alpha=hold(t,a,b,.18)
            w=asset(title,29).get_width()/2+54
            box(ink,480-w/2,448,w,60,.95*alpha,30)
            pic(title,480,477,None,alpha,29,white)
def frame(t):
    global c
    surface=ca.ImageSurface(ca.FORMAT_RGB24,1920,1080)
    c=ca.Context(surface);c.scale(2,2);c.set_line_cap(ca.LINE_CAP_ROUND);c.set_line_join(ca.LINE_JOIN_ROUND)
    if t<2.68:opening(t)
    elif 22<=t<26.44:
        tap(t)
        if t>=22.2:panel('beat'+str(int((t-22.2)*10/6+.0001)%4),480,110,680,64)
    else:
        room(t)
        if t<50:
            if t<5.6:local(-130+34*t,-79+9*t,0,1.31-.037*t)
            elif 9.8<=t<13.25 or 32<=t<38 or 42<=t<46.6:local(-125,-56,0,1.29)
            elif 21>t>=18.72 or 29.4<=t<32:local(-292,-44,0,1.47)
            else:local(24+12*sin(t),0)
            player(t);end()
            if 5.6<=t<9.8:
                a=hold(t,5.6,9.78,.49)
                box(paper,412,311,508,116,.96*a,23)
                pic('logo',666,369,448,a)
            if 10.2<=t<11.87 or 16.2<=t<17.87:panel('pitch',698,109,380,81)
            if 32.4<=t<34.8:panel('staff'+str(int(33<=t<33.6)),692,157,453,154)
            if 42.4<=t<45:panel('play'+str(min(25,int((t-42.4)*10))),695,161,435,83)
        else:
            for j,x,y,z in ([(1,1210,-148,1.72),(0,-250,-148,1.72)] if t<51.1 else [(2,446,-17,.58),(1,215,23,.79),(0,-76,86,1.01)]):
                local(x,y,0,z)
                if j and t<51.1:c.scale(-1,1)
                if t<51.1:
                    c.rectangle(0,0,424,580);c.clip()
                player(t,j);end()
            if t<51.1:box(paper,477,0,6,540)
    caption(t)
    if t>54.6:
        a=ramp(t,54.6,55.15)
        box(paper,0,0,960,540,a)
        pic('logo',325,154,489,a)
        pic(closing,325,277,None,a,38,ink)
        pic('qr',770,213,327,a)
        pic(url,480,429,None,a,30,ink)
    if t<.4:box(ink,0,0,960,540,1-s(t/.4))
    if t>59.38:box(ink,0,0,960,540,ramp(t,59.38,59.99))
    return surface
if __name__=='__main__':
    if sys.argv[1:]:
        for stamp in sys.argv[1:]:frame(float(stamp)).write_to_png(str(D/f'f{stamp}.png'))
    else:
        args='ffmpeg -y -loglevel error -f rawvideo -pix_fmt bgr0 -s 1920x1080 -r 60 -i - -i'.split()+[str(D/'mix.wav')]+('-c:v libx264 -threads 3 -preset veryfast -crf 17 -pix_fmt yuv420p -profile:v high -level:v 4.2 -c:a aac -b:a 192k -movflags +faststart -metadata'.split())+['comment=オリジナル合成音',str(D/'new.mp4')]
        proc=subprocess.Popen(args,stdin=subprocess.PIPE)
        for i in range(3600):
            if i%300==0:print(i,flush=True)
            proc.stdin.write(frame(i/60).get_data())
        proc.stdin.close()
        assert proc.wait()==0
