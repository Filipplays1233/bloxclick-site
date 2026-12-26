const $ = selector => document.querySelector(selector)
const example = $('#example')
const tool = $('#tool')
const results = $('#results')
const limit = value => Math.min(100, Math.round(value))
// Fall back to the pre-rename key so earlier free uses still count.
const uses = () => Number(localStorage.getItem('bloxclick-uses') ?? localStorage.getItem('frameiq-uses') ?? 0)

function analyze(image, heat) {
  const canvas = document.createElement('canvas')
  const width = canvas.width = 288
  const height = canvas.height = 162
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#13151a'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const data = ctx.getImageData(0, 0, width, height).data
  const count = width * height
  const light = new Float32Array(count)
  let sum = 0, squares = 0, color = 0
  for (let i = 0; i < count; i++) {
    const r = data[i*4], g = data[i*4+1], b = data[i*4+2]
    const v = light[i] = .299*r + .587*g + .114*b
    sum += v
    squares += v*v
    color += Math.max(r,g,b) - Math.min(r,g,b)
  }
  if (heat) {
    heat.width = width
    heat.height = height
    ctx.fillStyle = '#030c2aa6'
    ctx.fillRect(0,0,width,height)
  }
  if (heat) for (let y = 0; y < height; y += 9) {
    for (let x = 0; x < width; x += 9) {
      let strength = 0
      for (let row = y; row < y+9; row++) {
        for (let col = x; col < x+9; col++) {
          const i = row*width+col
          if (col && row) strength += Math.abs(light[i]-light[i-1]) + Math.abs(light[i]-light[i-width])
        }
      }
      if (heat) {
        const intensity = Math.min(1, strength/6500)
        const glow = ctx.createRadialGradient(x+4,y+4,0,x+4,y+4,14)
        glow.addColorStop(0, `hsla(${115*(1-intensity)},100%,55%,${intensity*.89})`)
        glow.addColorStop(1,'transparent')
        ctx.fillStyle = glow
        ctx.fillRect(x-10,y-10,28,28)
      }
    }
  }
  if (heat) heat.getContext('2d').drawImage(canvas,0,0)
  const spread = Math.sqrt(Math.max(0,squares/count-(sum/count)**2))
  return {contrast:limit(spread/0.75),color:limit(color/count/1.53),ratio:image.naturalWidth/image.naturalHeight}
}

function bars(values) {
  return values.map((value,i)=>`<div class="bar">${names[i]} · ${weights[i]}%<strong>${value}</strong></div><div class="track"><div style="width:${value}%"></div></div>`).join('')
}

const calm = matchMedia('(prefers-reduced-motion: reduce)')
function reveal(element) {
  element.scrollIntoView({behavior:calm.matches?'auto':'smooth',block:'start'})
  element.focus({preventScroll:true})
}

// Edit headings end with the region they refer to, so each can be pinned on the image.
function pinFor(heading) {
  const index = locations.map((name,i)=>heading.endsWith(name)?i:-1)
    .filter(i=>i>=0).sort((a,b)=>locations[b].length-locations[a].length)[0]
  return index===undefined ? null : [17+33*(index%3), 17+33*Math.floor(index/3)]
}
function pins(edits) {
  return edits.map(([heading],i)=>{
    const spot = pinFor(heading)
    return spot ? `<span style="left:${spot[0]}%;top:${spot[1]}%">${i+1}</span>` : ''
  }).join('')
}
function editList(edits) {
  return edits.map(([heading,reason])=>`<li><b>${heading}</b><p>${reason}</p></li>`).join('')
}

function viewSwitch(container, change) {
  for (const mode of ['Original','Main subject','Heatmap']) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = mode
    button.setAttribute('aria-pressed',String(mode==='Original'))
    button.onclick = ()=>{
      for (const tab of container.children) tab.setAttribute('aria-pressed',String(tab===button))
      change(mode)
    }
    container.append(button)
  }
}
function sourceFor(item, mode) {
  if (mode==='Main subject') return item.review.subject
  if (mode!=='Heatmap') return item.image.src
  if (!item.map) {
    const canvas = document.createElement('canvas')
    analyze(item.image,canvas)
    item.map = canvas.toDataURL()
  }
  return item.map
}

// sample.json stores a finished run on escape.png, so it opens without downloading the models.
const sample = (async ()=>{
  const image = new Image()
  image.src = example.src
  const response = await fetch('sample.json')
  if (!response.ok) throw new Error('Sample download failed')
  const {edits,...report} = await response.json()
  await image.decode()
  return {image,report,review:{edits,subject:'sample-subject.webp'}}
})()
sample.then(item=>{
  $('#total').textContent = item.report.score
  $('#hero-edits').innerHTML = editList(item.review.edits)
  $('#hero-pins').innerHTML = pins(item.review.edits)
  viewSwitch($('#hero-views'),mode=>{example.src = sourceFor(item,mode)})
}).catch(error=>{
  console.error(error)
  $('#hero-edits').innerHTML = '<li><b>The sample could not load</b><p>Refresh the page to try again. You can still analyze your own thumbnail.</p></li>'
})

let urls = []
function releaseImages() {
  urls.forEach(url=>URL.revokeObjectURL(url))
  urls = []
}

function renderReports(items, isSample=false) {
  const cards = items.map(({image,report,review},index)=>{
    const name = isSample?'Lava escape':'Draft '+(index+1)
    return `<article class="report"><div class="shot"><img class="preview" src="${image.src}" alt="${name}" style="aspect-ratio:${image.naturalWidth}/${image.naturalHeight}"><div class="pins" aria-hidden="true">${pins(review.edits)}</div></div>
      <div class="advice-col"><div class="report-head"><h3>${name}</h3><span class="points"><strong>${report.score}</strong>/100</span></div>
      <ol class="edits">${editList(review.edits)}</ol>
      <div class="tile"><img src="${image.src}" alt="${name} at phone tile size"><small>Phone tile, 192 × 108</small></div>
      <details><summary>Score breakdown</summary>${bars(report.values)}</details></div>
      <div>${referenceNote(report)}</div></article>`
  }).join('')
  results.innerHTML = `<div class="results-head"><h2>${isSample?'Sample report':'Your visual report'}</h2><div class="views" role="group" aria-label="Report image view"></div></div>
    <div class="reports ${items.length>1?'multi':'single'}">${cards}</div>
    <p class="fine">Scores estimate visual appeal from the selected references. Test on Roblox to measure player response.</p>`
  const previews = results.querySelectorAll('.preview')
  viewSwitch(results.querySelector('.views'),mode=>previews.forEach((preview,i)=>{preview.src = sourceFor(items[i],mode)}))
  reveal(results)
}

let running = false
async function showSample() {
  // Do not interrupt an analysis in progress.
  if (running) return $('#analyze').scrollIntoView()
  try {
    const item = await sample
    if (running) return
    releaseImages()
    renderReports([item],true)
  } catch {
    results.innerHTML = '<p role="alert">The sample could not load. Check your connection and refresh the page.</p>'
    reveal(results)
  }
}
$('#sample').onclick = showSample

function setupTool() {
  if (uses()>=3) {
    tool.innerHTML = '<div class="spent"><h3>All three free analyses used</h3><p>Pro is coming soon at $7.99/month. You can still explore the sample report.</p><button type="button" id="review">View sample report</button></div>'
    $('#review').onclick = showSample
    return
  }
  tool.innerHTML = `<input type="file" id="picker" hidden multiple accept="image/png,image/jpeg,image/webp">
    <button type="button" class="drop"><span class="plus" aria-hidden="true">+</span>Drop thumbnails here or browse<small>PNG, JPG or WebP, up to 10 MB each</small></button>
    <div class="controls"><div><label for="genre">Target genre</label>
    <select id="genre"><option value="">Suggest from each image</option>${genres.map(g=>`<option>${g}</option>`).join('')}</select></div>
    <div id="picked"></div><p id="files" role="status"></p>
    <button type="button" id="run" class="primary" disabled>Analyze thumbnails</button>
    <small>${3-uses()} of 3 free analyses left. The first one downloads about 105 MB of AI models.</small></div>`
  const drop = $('.drop'), input = $('#picker'), run = $('#run'), files = $('#files'), genre = $('#genre'), picked = $('#picked')
  let selected = [], thumbs = []
  function choose(list) {
    if (running || !list.length) return
    selected = [...list]
    thumbs.forEach(url=>URL.revokeObjectURL(url))
    thumbs = []
    picked.replaceChildren()
    const invalid = selected.length>3 || selected.some(file=>!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10485760)
    run.disabled = invalid
    files.textContent = invalid?'Choose up to 3 PNG, JPEG or WebP images under 10 MB each.':selected.map(file=>file.name).join(', ')
    if (invalid) return
    for (const file of selected) {
      const image = new Image()
      image.src = URL.createObjectURL(file)
      image.alt = ''
      thumbs.push(image.src)
      picked.append(image)
    }
  }
  drop.onclick = ()=>input.click()
  input.onchange = ()=>{choose(input.files);input.value = ''}
  drop.ondragover = event=>{event.preventDefault();if (!running) drop.classList.add('over')}
  drop.ondragleave = ()=>drop.classList.remove('over')
  drop.ondrop = event=>{event.preventDefault();drop.classList.remove('over');choose(event.dataTransfer.files)}
  run.onclick = async ()=>{
    // Another tab may have used the last free analysis.
    if (uses()>=3) return setupTool()
    running = true
    run.disabled = drop.disabled = genre.disabled = true
    run.textContent = 'Analyzing…'
    results.replaceChildren()
    releaseImages()
    try {
      const items = []
      for (const file of selected) {
        const image = new Image()
        image.src = URL.createObjectURL(file)
        urls.push(image.src)
        await image.decode()
        files.textContent = `Image ${items.length+1} of ${selected.length}: ${clipReady?'comparing genre references':'loading models and comparing genre references'}…`
        items.push(await assess(image,genre.value))
      }
      if (uses()>=3) {
        running = false
        return setupTool()
      }
      localStorage.setItem('bloxclick-uses',String(uses()+1))
      running = false
      thumbs.forEach(url=>URL.revokeObjectURL(url))
      setupTool()
      renderReports(items)
    } catch (error) {
      console.error(error)
      session = undefined
      running = false
      run.disabled = drop.disabled = genre.disabled = false
      run.textContent = 'Try again'
      files.textContent = 'Review failed. Check your files, connection and browser storage, then retry. No analysis was used.'
    }
  }
}
setupTool()
