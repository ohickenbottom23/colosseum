# simple flat avatars, gamepigeon style: round head, dot eyes, a few hair styles
SKIN = {"light":"#F5D0B5","fair":"#EBC09A","tan":"#D49A6A","brown":"#A86B45","deep":"#6E4428"}
def hair_shape(style, col):
    if style == "short":
        return f'<path d="M24 50 C22 28 38 18 52 18 C68 18 80 28 77 50 C72 38 62 33 50 33 C38 33 29 38 24 50Z" fill="{col}"/>'
    if style == "messy":
        return f'<path d="M23 50 C20 30 32 16 50 16 C68 16 81 28 78 50 L72 38 L66 44 L60 34 L52 42 L46 33 L39 42 L33 35 L28 44Z" fill="{col}"/>'
    if style == "buzz":
        return f'<path d="M26 46 C26 30 38 22 50 22 C62 22 75 30 74 46 C68 38 60 35 50 35 C40 35 32 38 26 46Z" fill="{col}" opacity="0.85"/>'
    if style == "curly":
        c = "".join(f'<circle cx="{x}" cy="{y}" r="8" fill="{col}"/>' for x,y in [(30,38),(38,28),(50,24),(62,28),(70,38),(44,30),(56,30)])
        return c
    if style == "long":
        return f'<path d="M22 70 C16 40 30 16 50 16 C70 16 84 40 78 70 L72 70 C74 50 68 36 50 34 C32 36 26 50 28 70Z" fill="{col}"/>'
    return ""
def eyes(style):
    if style == "happy":
        return '<path d="M38 55 q4 -5 8 0" stroke="#2A0A0C" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M55 55 q4 -5 8 0" stroke="#2A0A0C" stroke-width="3" fill="none" stroke-linecap="round"/>'
    if style == "sly":
        return '<circle cx="42" cy="55" r="3.4" fill="#2A0A0C"/><path d="M55 55 h8" stroke="#2A0A0C" stroke-width="3" stroke-linecap="round"/>'
    return '<circle cx="42" cy="55" r="3.6" fill="#2A0A0C"/><circle cx="59" cy="55" r="3.6" fill="#2A0A0C"/>'
def mouth(style):
    if style == "grin":
        return '<path d="M41 66 q9 9 18 0 z" fill="#2A0A0C"/>'
    if style == "smirk":
        return '<path d="M43 68 q8 4 15 -3" stroke="#2A0A0C" stroke-width="3" fill="none" stroke-linecap="round"/>'
    return '<path d="M42 66 q8 7 16 0" stroke="#2A0A0C" stroke-width="3" fill="none" stroke-linecap="round"/>'
def extra(item):
    # plus items and earned rank items
    if item == "cap_back":
        return '<path d="M26 44 C26 26 40 18 52 18 C66 18 76 28 75 44 Z" fill="#73000A"/><rect x="40" y="38" width="22" height="5" rx="2.5" fill="#5A0008"/><circle cx="51" cy="19" r="2.5" fill="#C9A227"/>'
    if item == "shades":
        return '<rect x="33" y="50" width="15" height="9" rx="3" fill="#1B1410"/><rect x="52" y="50" width="15" height="9" rx="3" fill="#1B1410"/><rect x="47" y="52" width="6" height="2.5" fill="#1B1410"/>'
    if item == "headband":
        return '<rect x="25" y="38" width="51" height="7" rx="3" fill="#5B8FC7"/>'
    if item == "helmet":
        return '<path d="M24 52 C22 28 36 16 50 16 C64 16 78 28 76 52 L68 52 L66 40 L34 40 L32 52Z" fill="#C9A227"/><path d="M50 4 C58 6 62 12 62 18 L38 18 C38 12 42 6 50 4Z" fill="#B3001B"/>'
    if item == "chain":
        return '<path d="M34 86 q16 10 32 0" stroke="#C9A227" stroke-width="3.5" fill="none"/>'
    if item == "beanie":
        return '<path d="M25 46 C25 24 40 15 50 15 C62 15 76 24 75 46 Z" fill="#F2A65A"/><rect x="24" y="40" width="52" height="8" rx="3" fill="#D98A3E"/><circle cx="50" cy="13" r="5" fill="#F7F0E3"/>'
    if item == "laurel":
        leaves = "".join(f'<ellipse cx="{x}" cy="{y}" rx="5" ry="2.6" transform="rotate({r} {x} {y})" fill="#C9A227"/>' for x,y,r in [(30,30,-40),(25,40,-70),(24,51,-90),(70,30,40),(75,40,70),(76,51,90)])
        return leaves
    return ""
def avatar(size=40, skin="tan", hair="short", hair_col="#3B2618", eye="dot", mth="smile", bg="#5B8FC7", items=(), ring=None, frame=None, shirt="#F7F0E3"):
    s = SKIN.get(skin, skin)
    hairsvg = "" if ("cap_back" in items or "helmet" in items or "beanie" in items) and hair != "long" else hair_shape(hair, hair_col)
    if hair == "long" and ("cap_back" in items or "beanie" in items or "helmet" in items):
        hairsvg = hair_shape("long", hair_col)
    under = "".join(extra(i) for i in items if i in ("chain",))
    over = "".join(extra(i) for i in items if i not in ("chain","laurel"))
    laurel = extra("laurel") if "laurel" in items else ""
    ringsvg = f'<circle cx="50" cy="50" r="48" fill="none" stroke="{ring}" stroke-width="4"/>' if ring else ""
    return f'''<svg width="{size}" height="{size}" viewBox="0 0 100 100" style="flex-shrink:0;display:block" aria-hidden="true">
<defs><clipPath id="c{abs(hash((skin,hair,bg,items,size)))%99999}"><circle cx="50" cy="50" r="50"/></clipPath></defs>
<g clip-path="url(#c{abs(hash((skin,hair,bg,items,size)))%99999})"><rect width="100" height="100" fill="{bg}"/>
<rect x="44" y="70" width="12" height="12" fill="{s}"/><path d="M20 100 C22 84 34 78 50 78 C66 78 78 84 80 100Z" fill="{shirt}"/>{under}
<circle cx="50" cy="54" r="26" fill="{s}"/><circle cx="24" cy="56" r="5" fill="{s}"/><circle cx="76" cy="56" r="5" fill="{s}"/>
{hairsvg}{eyes(eye)}{mouth(mth)}{over}</g>{laurel}{ringsvg}</svg>'''

# the cast. chad has plus items (backwards cap + shades), others are free looks
CAST = {
 "Chad":  dict(skin="fair", hair="short", hair_col="#5A3A22", eye="dot", mth="grin", bg="#C9A227", items=("cap_back","shades","chain"), shirt="#2A0A0C"),
 "Squid": dict(skin="light", hair="messy", hair_col="#E8C25A", eye="happy", mth="smile", bg="#5B8FC7", shirt="#F2A65A"),
 "Aron":  dict(skin="deep", hair="buzz", hair_col="#1B1410", eye="dot", mth="smirk", bg="#F2A65A", shirt="#3A4A5C"),
 "Jake":  dict(skin="light", hair="curly", hair_col="#B5532A", eye="dot", mth="smile", bg="#3D6B35", shirt="#F7F0E3"),
 "Ben":   dict(skin="tan", hair="short", hair_col="#1B1410", eye="sly", mth="smile", bg="#8C6A2E", shirt="#73000A"),
}
def av_of(name, size=40, ring=None):
    return avatar(size=size, ring=ring, **CAST[name])
