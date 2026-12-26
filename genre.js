const genres = ['Obby & escape','Horror & survival','Combat & shooters','Roleplay & social','Pets & collecting','Simulator & tycoon','Sports','Driving & racing']
const names = ['Gameplay & curiosity','Composition & focus','Mobile readability','Color & contrast','Genre fit & originality']
const weights = [30,25,20,15,10]
let clipReady

async function loadClip() {
  // Load the vision encoder on demand. Reference and text embeddings are precomputed.
  const bytes = new Uint8Array(89117001)
  for (let i=0;i<5;i++) {
    const response = await fetch('clip-'+i+'.bin')
    if (!response.ok) throw new Error('Vision download failed')
    bytes.set(new Uint8Array(await response.arrayBuffer()),i*18000000)
  }
  const model = await ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
  const library = await (await fetch('research.json')).json()
  return {model,library}
}

async function encodeImage(model,image) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 224
  const context = tile.getContext('2d')
  context.fillStyle = '#13151a'
  context.fillRect(0,0,224,224)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image,0,0,224,224)
  const data = context.getImageData(0,0,224,224).data
  const pixels = 224*224
  const input = new Float32Array(3*pixels)
  const mean = [.48145466,.4578275,.40821073]
  const deviation = [.26862954,.26130258,.27577711]
  for (let c=0;c<3;c++) {
    for(let i=0;i<pixels;i++) input[c*pixels+i]=(data[4*i+c]/255-mean[c])/deviation[c]
  }
  const result = await model.run({pixel_values:new ort.Tensor('float32',input,[1,3,224,224])})
  const features = result.image_embeds.data
  const length = Math.hypot(...features)
  return features.map(value=>value/length)
}

const points = value=>Math.max(0,Math.min(100,Math.round(value)))
function scoreDraft(visual,review,embedding,library,genre) {
  const similarity = vector=>vector.reduce((sum,v,i)=>sum+v*embedding[i],0)
  const candidates = library.cases.map(item=>({
    item, scene:similarity(item.language), appearance:similarity(item.visual)
  }))
  const baseline = Math.max(...library.neutral.map(similarity))
  const bestScene = Math.max(...candidates.map(match=>match.scene))
  const ranked = candidates.filter(match=>!genre||match.item.genre===genre)
  ranked.sort((a,b)=>(b.scene-a.scene)+.075*(b.appearance-a.appearance))
  const {item,scene,appearance} = ranked[0]
  const margin = scene-baseline
  const ambiguous = margin<.005 || bestScene-scene>.025 || visual.contrast<12
  const {coverage,separation,reliable} = review
  // These are design heuristics. Similarity to one game is not a performance label.
  const action = points(50+margin*1000-(bestScene-scene)*500)
  const size = reliable ? points(Math.min(coverage*5,(100-coverage)*3)) : 15
  const composition = points(.45*size+.55*separation)
  const mobile = points(.4*size+.35*separation+.25*visual.contrast-(Math.abs(visual.ratio-16/9)>.025?15:0))
  const color = points(.7*visual.contrast+.3*visual.color)
  const fit = points((appearance-.35)*250)
  const originality = points((1-Math.max(...candidates.map(c=>c.appearance)))*300)
  const genreScore = points(.5*action+.35*fit+.15*originality)
  const values = [action,composition,mobile,color,genreScore]
  const score = Math.round(values.reduce((sum,v,i)=>sum+v*weights[i],0)/100)
  return {score,values,item,ambiguous}
}

async function assess(image,genre) {
  const review = await critique(image)
  clipReady ??= loadClip().catch(error=>{clipReady=undefined;throw error})
  const {model,library} = await clipReady
  const features = await encodeImage(model,image)
  const report = scoreDraft(analyze(image),review,features,library,genre)
  return {image,review,report}
}

function referenceNote({item,ambiguous}) {
  const lead = ambiguous ? 'Weak match. Check whether a new player can spot this genre cue' : 'Closest gameplay cue'
  return `<div class="reference"><b>${item.genre}</b>
    <p>${lead} — ${item.idea}.</p>
    <p><strong>Try this edit</strong><br>${item.tip}</p>
    <small>Reference · <a target="_blank" rel="noopener" href="${item.url}">${item.name}</a> (Oct 2026)<br>${item.observation}</small></div>`
}
