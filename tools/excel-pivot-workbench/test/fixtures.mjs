import ExcelJS from 'exceljs';

export async function syntheticFiles(){
 const files=[];
 for(const [channel,count] of [['抖音',12],['京东',5],['生态链',107],['天猫',1]]){
   const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('订单明细');
   sheet.addRow(['内部订单号','线上订单号','店铺名称','商品名称','颜色及规格','数量','状态','发货仓']);
   const sums=new Map();
   for(let i=0;i<count;i++){
     const name='模拟长名称家用电器型号'+i%3,spec='白色';
     sheet.addRow(['TEST-'+i,'0000000000000000000'+i,'模拟店',name,spec,1,'已发货','模拟仓']);
     sums.set(name,(sums.get(name)||0)+1);
   }
   const pivot=book.addWorksheet('透视表');pivot.addRow(['商品名称','颜色及规格','求和项:数量']);
   for(const [name,qty] of sums)pivot.addRow([name,'白色',qty]);pivot.addRow(['总计','',count]);
   files.push({name:channel+'.xlsx',buffer:await book.xlsx.writeBuffer()});
 }
 return files;
}
