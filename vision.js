// U²-Net's compact model estimates salient foreground at 320 x 320.
const side = 320
const area = side * side
let session
async function detectSubject(pixels) {
  if (!session) {
    ort.env.wasm.numThreads = 1
    session = ort.InferenceSession.create('u2netp.onnx', {executionProviders:['wasm']})
  }
  const model = await session
  const input = new Float32Array(3 * area)
  const means = [.485,.456,.406]
  const deviations = [.229,.224,.225]
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < area; i++) {
      input[channel*area+i] = (pixels[4*i+channel]/255-means[channel])/deviations[channel]
    }
  }
  const tensor = new ort.Tensor('float32',input,[1,3,side,side])
  const outputs = await model.run({[model.inputNames[0]]:tensor})
  return outputs[model.outputNames[0]].data
}

function colorName([r,g,b]) {
  const high = Math.max(r,g,b)
  const range = high - Math.min(r,g,b)
  if (high < 48) return 'near-black'
  if (range < 28) return high > 210 ? 'white' : high < 110 ? 'dark gray' : 'gray'
  const hue = high === r ? (g-b)/range : high === g ? 2+(b-r)/range : 4+(r-g)/range
  return ['red','orange','yellow','lime','green','green','cyan','blue','blue','purple','magenta','pink'][Math.round(hue*2+12)%12]
}

const locations = ['top left','top center','top right','middle left','center','middle right','bottom left','bottom center','bottom right']
function region(x,y) {
  return Math.floor(y*3/side)*3 + Math.floor(x*3/side)
}

async function critique(image) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle = '#13151a'
  ctx.fillRect(0,0,side,side)
  ctx.drawImage(image,0,0,side,side)
  const frame = ctx.getImageData(0,0,side,side)
  const pixels = frame.data
  const mask = await detectSubject(pixels)
  const light = new Float32Array(area)
  const zones = locations.map(name=>({name,background:0,texture:0,edges:0,weak:0,brightness:0,colors:[0,0,0]}))
  let count = 0, sumX = 0, sumY = 0, foregroundEdges = 0
  let darkest = 255, brightest = 0
  for (let i=0;i<area;i++) {
    const x = i%side, y = Math.floor(i/side)
    const value = light[i] = .299*pixels[4*i]+.587*pixels[4*i+1]+.114*pixels[4*i+2]
    darkest = Math.min(darkest,value)
    brightest = Math.max(brightest,value)
    if (mask[i]>.5) {
      count++
      sumX += x
      sumY += y
    }
  }

  // Compare across the silhouette, excluding uncertain mask boundaries.
  for (let y=4;y<side-4;y++) {
    for (let x=4;x<side-4;x++) {
      const i = y*side+x
      const zone = zones[region(x,y)]
      const detail = Math.abs(light[i]-light[i-1])+Math.abs(light[i]-light[i-side])
      if (mask[i]<.2) {
        zone.background++
        zone.texture += detail
        for (let c=0;c<3;c++) zone.colors[c]+=pixels[4*i+c]
      }
      if (mask[i]<.65) continue
      foregroundEdges += detail
      for (const delta of [-4,4,-4*side,4*side]) {
        if (mask[i+delta]>.25) continue
        zone.edges++
        if (Math.abs(light[i]-light[i+delta])<35) {
          zone.weak++
          zone.brightness += light[i]
        }
      }
    }
  }
  const edits = []
  const coverage = Math.round(count/area*100)
  const position = count ? locations[region(sumX/count,sumY/count)] : 'center'
  if (Math.abs(image.naturalWidth/image.naturalHeight-16/9)>.025) {
    edits.push(['Fix the crop first',`Your ${image.naturalWidth} × ${image.naturalHeight} image is ${image.naturalWidth/image.naturalHeight<16/9?'too tall':'too wide'} for a 16:9 tile. Extend the ${image.naturalWidth/image.naturalHeight<16/9?'left and right edges':'top and bottom'} before cropping so the original scene survives the feed preview.`])
  }
  const reliable = coverage>=2 && coverage<=90 && brightest-darkest>25
  if (!reliable) {
    edits.push(['Establish one focal point',brightest-darkest<25 ? 'The frame is nearly flat in brightness. Add a clearly lit character or reward against a darker backdrop so the action survives at small size.' : `The model marked ${coverage}% of the frame as foreground, so it could not isolate a reliable subject. Try a version with one dominant silhouette against a quieter backdrop and check the outline at phone size.`])
  } else {
    const weak = zones.filter(z=>z.edges>60 && z.weak/z.edges>.22).sort((a,b)=>b.weak-a.weak)[0]
    if (weak) {
      const rim = weak.brightness/weak.weak>128?'dark navy':'pale gold'
      edits.push([`Separate the outline · ${weak.name}`,`Add a thin ${rim} rim just along this part of the subject. ${Math.round(100*weak.weak/weak.edges)}% of sampled edges here have a small brightness difference from the background, so the outline can disappear when shrunk.`])
    }
    const size = `The detected subject covers about ${coverage}% of the frame, centered at the ${position}.`
    if (coverage<20) {
      const zoom = Math.min(2,Math.sqrt(22/coverage))
      edits.unshift(['Bring the subject closer',size+` Test a ${Math.round((zoom-1)*100)}% zoom around that point, keeping the full outline in frame. That would give the subject roughly ${Math.round(coverage*zoom*zoom)}% of the tile and make its shape easier to recognize on a phone.`])
    }
    if (coverage>65) edits.push(['Give the action more room',size+' Test pulling back about 10% to reveal more of the setting and show what the player is reacting to.'])
    const busy = zones.filter(z=>z.background>2600).sort((a,b)=>b.texture/b.background-a.texture/a.background)[0]
    if (busy && busy.texture/busy.background>12) {
      const color = colorName(busy.colors.map(v=>v/busy.background))
      const relative = Math.round(100*busy.texture/busy.background/Math.max(1,foregroundEdges/count))
      edits.push([`Simplify the ${busy.name}`,`Try softening the ${color} background in this area with a 4–6 px blur at 1920 × 1080. It has the busiest background texture${relative>=100?' and at least as much fine detail as the subject':''}. Keeping the silhouette sharp will help it stand out.`])
    }
    if (coverage>=20 && coverage<=65) edits.push(['Keep the framing',size+' Keep that scale in the next draft and change only the background treatment so you can judge the effect on readability.'])
    if (edits.length===1) edits.push(['Protect the silhouette',`Keep text and effects away from the ${position}. That is the center of the detected subject, where an overlay is most likely to hide important detail.`])
  }
  for (let i=0;i<area;i++) {
    for (let c=0;c<3;c++) pixels[4*i+c]*=.2+.8*Math.min(1,Math.max(0,mask[i]))
  }
  ctx.putImageData(frame,0,0)
  const preview = document.createElement('canvas')
  const scale = 720/Math.max(image.naturalWidth,image.naturalHeight)
  preview.width = Math.max(1,Math.round(image.naturalWidth*scale))
  preview.height = Math.max(1,Math.round(image.naturalHeight*scale))
  preview.getContext('2d').drawImage(canvas,0,0,preview.width,preview.height)
  const edgeCount = zones.reduce((n,z)=>n+z.edges,0)
  const weakCount = zones.reduce((n,z)=>n+z.weak,0)
  const separation = reliable && edgeCount ? 100*(1-weakCount/edgeCount) : 0
  return {edits, subject:preview.toDataURL('image/jpeg',.9),coverage,reliable,separation}
}
