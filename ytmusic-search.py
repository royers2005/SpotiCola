import functools,json,re,sys
import requests
from ytmusicapi import YTMusic
try:
    data=json.load(sys.stdin)
    query=str(data.get('query','')).strip()
    if not 2<=len(query)<=100: raise ValueError('query')
    session=requests.Session()
    session.request=functools.partial(session.request,timeout=7)
    yt=YTMusic(requests_session=session,language='en')
    page=max(1,min(5,int(data.get('page',1))))
    offset=(page-1)*10
    results=yt.search(query,filter='songs',limit=offset+11)
    items=[]
    for song in results:
        video=song.get('videoId','')
        if not re.fullmatch(r'[\w-]{11}',video) or song.get('isAvailable') is False: continue
        items.append({'video':video,'title':str(song.get('title','Video de YouTube'))[:200],'channel':', '.join(a.get('name','') for a in song.get('artists',[]))[:150]})
        if len(items)>=offset+11: break
    print(json.dumps({'items':items[offset:offset+10],'hasMore':len(items)>offset+10 and page<5},ensure_ascii=True))
except Exception:
    print(json.dumps({'error':'YTMUSIC_UNAVAILABLE'}))
    sys.exit(1)

