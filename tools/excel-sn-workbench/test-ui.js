window.demoScan = keys => {
  for (const code of keys) document.querySelector('#code').dispatchEvent(
    new KeyboardEvent('keydown',{code,key:'Process',bubbles:true,cancelable:true,shiftKey:code.startsWith('Key')})
  );
};
demoScan(['Digit9','KeyX','KeyY','Digit1','Digit2','Digit3','Digit4','Digit5']);
