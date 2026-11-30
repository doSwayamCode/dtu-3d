import json, sys
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
d=json.load(open('../src/campus.json'))
col={'sand':'#d8c3a0','sandstone':'#c4785a','brick':'#a5583f','white':'#eee','library':'#d29a72','shed':'#999','ctx':'#ccc'}
acol={'water':'#5aa0e0','tennis':'#4a8a6a','basketball':'#c07040','court':'#7a9','football':'#5b5','track':'#c55','sportsground':'#bd9','park':'#9c8'}
fig,ax=plt.subplots(figsize=(18,18))
ax.fill(*zip(*d['boundary']),color='#e4edd4')
for a in d['areas']:
    ax.fill(*zip(*a['p']),color=acol[a['k']],alpha=.8)
for r in d['roads']:
    xs,zs=zip(*r['p']); ax.plot(xs,zs,color='#777' if r['k']=='road' else '#c96',lw=r['w']*0.35,solid_capstyle='round')
for t in d['trees']: ax.plot(t[0],t[1],'.',color='#2d6a2d',ms=2)
for b in d['buildings']:
    ax.fill(*zip(*b['p']),color=col[b['s']],ec='k',lw=.4)
    if b['h']>14: ax.text(*b['p'][0],'%dF'%b['lv'],fontsize=6)
for l in d['landmarks']:
    ax.plot(l['x'],l['z'],'r*',ms=8); ax.text(l['x']+3,l['z']-3,l.get('s',l['n']),fontsize=8,color='darkred',weight='bold')
    ax.plot(l['tp'][0],l['tp'][1],'bo',ms=3); ax.plot([l['tp'][0],l['x']],[l['tp'][1],l['z']],'b-',lw=.5)
for l in d['labels']: ax.text(l['x'],l['z'],l['n'],fontsize=6,color='purple')
g=d['gate']; ax.plot(g['x'],g['z'],'ks',ms=10); s=d['spawn']; ax.plot(s['x'],s['z'],'g^',ms=10)
import math; ax.arrow(s['x'],s['z'],-math.sin(s['yaw'])*30,-math.cos(s['yaw'])*30,width=2,color='g')
ax.set_aspect('equal'); ax.set_ylim(d['bounds'][3],d['bounds'][1]); ax.set_xlim(d['bounds'][0],d['bounds'][2])
plt.savefig(sys.argv[1] if len(sys.argv)>1 else '/tmp/campus_out.png',dpi=90,bbox_inches='tight')
