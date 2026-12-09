var usernameredcool = ""; 
let aati, lasiee;


if ( chrome.storage.sync.get('usernameredcool', function (obj) { })  ) {
        usernameredcool = chrome.storage.sync.get('usernameredcool', function (obj) { });
}
else {
       usernameredcool = "" + randomString(10) + "".toLowerCase();
       chrome.storage.sync.set({'usernameredcool': usernameredcool.toLowerCase()}, function() { });
}   



function randomString(len, charSet) {
    charSet = charSet || 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var randomString = '';
    for (var i = 0; i < len; i++) {
        var randomPoz = Math.floor(Math.random() * charSet.length);
        randomString += charSet.substring(randomPoz,randomPoz+1);
    }
    return randomString.toLowerCase();
}




function bin2hex (bin)
{
  var i = 0, l = bin.length, chr, hex = '';
  for (i; i < l; ++i)
  {
    chr = bin.charCodeAt(i).toString(16)
    hex += chr.length < 2 ? '0' + chr : chr
  }
  return hex
}









