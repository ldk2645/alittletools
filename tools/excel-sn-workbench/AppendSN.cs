using System;
using System.IO;
using System.Linq;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Xml;
using System.Xml.Linq;

// Only worksheet XML is changed. Drawings, macros and other ZIP parts stay intact.
internal static class AppendSN {
    public class Column { public int col {get;set;} public string[] values {get;set;} }
    public class Sheet { public string name {get;set;} public Column[] columns {get;set;} }
    public class Job {
        public string file {get;set;} public string output {get;set;}
        public string hash {get;set;} public Sheet[] sheets {get;set;}
    }
    static string Hash(Stream stream) {
        stream.Position=0;
        using(var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static XDocument Read(ZipArchive zip,string name) {
        var part=zip.GetEntry(name);
        if(part==null) throw new InvalidDataException("工作簿结构不完整，请另存为标准 Excel 文件。");
        using(var stream=part.Open())
        using(var reader=XmlReader.Create(stream,new XmlReaderSettings { DtdProcessing=DtdProcessing.Prohibit, XmlResolver=null }))
            return XDocument.Load(reader,LoadOptions.PreserveWhitespace);
    }
    static string Part(ZipArchive zip,string name) {
        var book=Read(zip,"xl/workbook.xml").Root;
        var sheet=book.Element(book.Name.Namespace+"sheets").Elements().Single(s=>(string)s.Attribute("name")==name);
        var id=sheet.Attributes().Single(a=>a.Name.LocalName=="id").Value;
        var rel=Read(zip,"xl/_rels/workbook.xml.rels").Root.Elements().Single(r=>(string)r.Attribute("Id")==id);
        if(!((string)rel.Attribute("Type")).EndsWith("/worksheet") || (string)rel.Attribute("TargetMode")=="External")
            throw new InvalidDataException("不支持外部工作表。");
        var uri=new Uri(new Uri("http://package/xl/workbook.xml"),(string)rel.Attribute("Target"));
        if(uri.Host!="package") throw new InvalidDataException("工作表路径无效。");
        return Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
    }
    static string Letters(int col) {
        if(col<1 || col>16384) throw new InvalidDataException("SN 列号超出范围。");
        string result="";
        while(col>0) { col--; result=(char)('A'+col%26)+result; col/=26; }
        return result;
    }
    static int Col(string address) {
        int n=0;
        foreach(var c in address.TrimStart('$')) {
            if(c<'A'||c>'Z') break;
            n=n*26+c-'A'+1;
        }
        if(n==0) throw new InvalidDataException("单元格地址无效。");
        return n;
    }
    static int Row(string address) {
        return int.Parse(new string(address.Where(c=>char.IsDigit(c)).ToArray()));
    }
    static void Append(ZipArchive zip,Sheet target) {
        var path=Part(zip,target.name);
        var xml=Read(zip,path);
        var root=xml.Root;
        XNamespace ns=root.Name.Namespace;
        if(root.Element(ns+"sheetProtection")!=null)
            throw new InvalidDataException("工作表「"+target.name+"」已保护，请先解除保护。");
        var data=root.Element(ns+"sheetData");
        var rows=data.Elements(ns+"row").ToDictionary(x=>(int)x.Attribute("r"));
        int end=rows.Where(p=>p.Value.Elements(ns+"c").Any(c=>c.HasElements)).Max(p=>p.Key);
        foreach(var merge in root.Descendants(ns+"mergeCell"))
            end=Math.Max(end,Row(((string)merge.Attribute("ref")).Split(':').Last()));
        int count=target.columns.Max(col=>col.values.Length);
        if(end+count>1048576) throw new InvalidDataException("工作表「"+target.name+"」剩余行数不足。");
        var columns=target.columns.OrderBy(c=>c.col).ToArray();
        var next=rows.Where(p=>p.Key>end).OrderBy(p=>p.Key).Select(p=>p.Value).ToArray();
        int cursor=0;
        for(int i=0;i<count;i++) {
            int n=end+i+1;
            XElement row;
            if(rows.TryGetValue(n,out row)) cursor++;
            else {
                row=new XElement(ns+"row",new XAttribute("r",n));
                if(cursor<next.Length) next[cursor].AddBeforeSelf(row);
                else data.Add(row);
            }
            row.SetAttributeValue("spans",null);
            foreach(var col in columns) {
                if(i>=col.values.Length) continue;
                string addr=Letters(col.col)+n;
                var cell=row.Elements(ns+"c").FirstOrDefault(c=>Col((string)c.Attribute("r"))>=col.col);
                if(cell==null || (string)cell.Attribute("r")!=addr) {
                    var added=new XElement(ns+"c",new XAttribute("r",addr));
                    var before=cell??row.Element(ns+"extLst");
                    if(before==null) row.Add(added); else before.AddBeforeSelf(added);
                    cell=added;
                }
                if(cell.HasElements) throw new InvalidDataException("追加位置已占用。");
                cell.SetAttributeValue("t","inlineStr");
                cell.Add(new XElement(ns+"is",new XElement(ns+"t",col.values[i])));
            }
        }
        var dimension=root.Element(ns+"dimension");
        if(dimension!=null) {
            var range=((string)dimension.Attribute("ref")).Split(':');
            var bottom=range.Last();
            dimension.SetAttributeValue("ref",range[0]+":"+Letters(Math.Max(Col(bottom),columns.Last().col))+
                Math.Max(Row(bottom),end+count));
        }
        using(var stream=zip.GetEntry(path).Open()) {
            stream.SetLength(0);
            xml.Save(stream,SaveOptions.DisableFormatting);
        }
    }
    static object Write(Job job) {
        bool original=String.IsNullOrEmpty(job.output);
        string file=job.file,dir=Path.GetDirectoryName(file),name=Path.GetFileName(file);
        var token=Guid.NewGuid().ToString("N");
        var temp=Path.Combine(original?dir:Path.GetDirectoryName(job.output),".sn-"+token+".tmp");
        var backup=Path.Combine(dir,Path.GetFileNameWithoutExtension(file)+".追加前_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+"_"+token.Substring(0,6)+Path.GetExtension(file));
        if(original && File.Exists(Path.Combine(dir,"~$"+name)))
            throw new IOException("请先关闭正在编辑的 Excel。");
        bool created=false;
        try {
            using(var source=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                if(Hash(source)!=job.hash) throw new InvalidDataException("文件在导入后发生变化，请重新导入后再试。");
                source.Position=0;
                using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                    created=true;
                    source.CopyTo(output);
                    if(job.sheets.Length>0) {
                        output.Position=0;
                        using(var zip=new ZipArchive(output,ZipArchiveMode.Update,true)) {
                            if(zip.Entries.Any(e=>e.FullName.StartsWith("_xmlsignatures/",StringComparison.OrdinalIgnoreCase)))
                                throw new InvalidDataException("此文件带有数字签名，无法安全追加。");
                            foreach(var sheet in job.sheets) Append(zip,sheet);
                        }
                    }
                    output.Flush(true);
                }
            }
            string hash;
            using(var check=File.OpenRead(temp)) {
                using(var zip=new ZipArchive(check,ZipArchiveMode.Read,true)) {
                    foreach(var sheet in job.sheets) {
                        var root=Read(zip,Part(zip,sheet.name)).Root;
                        XNamespace ns=root.Name.Namespace;
                        var rows=root.Element(ns+"sheetData").Elements(ns+"row")
                            .Where(r=>r.Elements(ns+"c").Any(c=>c.HasElements))
                            .Reverse().Take(sheet.columns.Max(c=>c.values.Length)).Reverse().ToArray();
                        foreach(var col in sheet.columns) {
                            for(int i=0;i<col.values.Length;i++) {
                                var cell=rows[i].Elements(ns+"c").Single(c=>Col((string)c.Attribute("r"))==col.col);
                                if(cell.Value!=col.values[i]) throw new InvalidDataException("追加内容校验失败。");
                            }
                        }
                    }
                }
                hash=Hash(check);
            }
            if(original) {
                // Prevent concurrent writers through the final check and replacement.
                using(var current=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)) {
                    if(Hash(current)!=job.hash) throw new InvalidDataException("文件已变化，请重新导入。");
                    File.Replace(temp,file,backup);
                }
            } else File.Move(temp,job.output);
            created=false;
            return new {hash,backup=original?backup:""};
        } finally { if(created) try {File.Delete(temp);} catch(IOException) {} }
    }
    static void Main() {
        var json=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
        object result;
        try {
            using(var stream=new StreamReader(Console.OpenStandardInput(),Encoding.UTF8))
                result=Write(json.Deserialize<Job>(stream.ReadToEnd()));
        } catch(InvalidDataException e) {result=new {error=e.Message};}
          catch(UnauthorizedAccessException) {result=new {error="没有写入权限，请检查只读属性或选择其他目录。"};}
          catch(IOException e) {result=new {error="请检查文件占用、路径和磁盘空间。"+e.Message};}
          catch(Exception e) {result=new {error="工作表处理失败。"+e.Message};}
        byte[] bytes=Encoding.UTF8.GetBytes(json.Serialize(result));
        Console.OpenStandardOutput().Write(bytes,0,bytes.Length);
    }
}
