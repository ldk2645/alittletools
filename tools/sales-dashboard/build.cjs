const fs=require('node:fs'), path=require('node:path');
process.chdir(__dirname);
const read=f=>fs.readFileSync(f,'utf8');
const lib=path.dirname(require.resolve('exceljs/package.json',{paths:[__dirname,path.resolve('../excel-pivot-workbench')]}));
const js='/*\n'+read(path.join(lib,'LICENSE'))+'\n*/\n'+read(path.join(lib,'dist/exceljs.min.js')).replace(/\/\/# sourceMappingURL=.*/g,'');
const html=read('index.html')
.replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>'<style>'+read(file)+'</style>')
.replace('<script src="../../shared-ui/preferences.js"></script>',()=>'<script>'+read('../../shared-ui/preferences.js').replace('#searchInput,','#subSearch,')+'</script>')
.replace('<script src="exceljs.min.js"></script>',()=>'<script>'+js.replace(/<\/script/gi,'<\\/script')+'\n</script>')
.replace('<script src="import.js"></script>',()=>'<script>'+read('import.js')+'</script>');
fs.mkdirSync('.runtime',{recursive:true});
fs.writeFileSync('.runtime/SalesDashboard.html',html);
