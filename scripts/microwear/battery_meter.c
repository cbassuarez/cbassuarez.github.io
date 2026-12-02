/* Selected, read-only Apple Silicon battery telemetry. No SMC write command.
 * IOKit transport layout: https://github.com/vladkens/macmon/blob/main/src/sources.rs
 * Battery key units and firmware detection:
 * https://github.com/torvalds/linux/blob/master/drivers/power/supply/macsmc-power.c
 * Compile: cc -O2 battery_meter.c -framework IOKit -framework CoreFoundation -o battery_meter
 *
 * SMC transport adapted from macmon, MIT License:
 * Copyright (c) 2024 vladkens
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <mach/mach.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#include <time.h>
typedef struct { uint8_t major,minor,build,reserved; uint16_t release; } Vers;
typedef struct { uint16_t version,length; uint32_t cpu,gpu,mem; } PLimit;
typedef struct { uint32_t size,type; uint8_t attributes; } KeyInfo;
typedef struct { uint32_t key; Vers vers; PLimit limit; KeyInfo info; uint8_t result,status,command; uint32_t data32; uint8_t bytes[32]; } KeyData;
_Static_assert(sizeof(KeyData)==80,"SMC ABI layout");
static uint32_t fourcc(const char *s) { return (uint32_t)(uint8_t)s[0]<<24|(uint32_t)(uint8_t)s[1]<<16|(uint32_t)(uint8_t)s[2]<<8|(uint8_t)s[3]; }
static int read_key(io_connect_t conn,const char *key,KeyData *out) {
    KeyData in={0}; size_t n=sizeof(*out); in.key=fourcc(key); in.command=9; memset(out,0,n);
    kern_return_t error=IOConnectCallStructMethod(conn,2,&in,sizeof(in),out,&n);
    if(error||out->result) return 1;
    in.info=out->info; in.command=5; n=sizeof(*out); memset(out,0,n);
    error=IOConnectCallStructMethod(conn,2,&in,sizeof(in),out,&n);
    if(error||out->result) return 1;
    out->info=in.info; return 0;
}
static int word(io_connect_t conn,const char *key,const char *type,uint16_t *out) {
    KeyData value; if(read_key(conn,key,&value)||value.info.size!=2||value.info.type!=fourcc(type)) return 1;
    *out=(uint16_t)value.bytes[0]|(uint16_t)value.bytes[1]<<8; return 0;
}
static int flag(io_connect_t conn,const char *key,int *out) {
    KeyData value; if(read_key(conn,key,&value)||value.info.size!=1||value.bytes[0]>1) return 1;
    *out=value.bytes[0]; return 0;
}
static double thermistor(io_connect_t conn) {
    KeyData value; float out;
    if(read_key(conn,"TB0T",&value)||value.info.size!=4||value.info.type!=fourcc("flt ")) return NAN;
    memcpy(&out,value.bytes,4); return out;
}
static int open_smc(io_connect_t *connection) {
    io_iterator_t iterator=0; io_service_t service;
    if(IOServiceGetMatchingServices(kIOMainPortDefault,IOServiceMatching("AppleSMC"),&iterator)) return 1;
    while((service=IOIteratorNext(iterator))) {
        io_name_t name; IORegistryEntryGetName(service,name);
        if(!strcmp(name,"AppleSMCKeysEndpoint")) IOServiceOpen(service,mach_task_self(),0,connection);
        IOObjectRelease(service); if(*connection) break;
    }
    IOObjectRelease(iterator); return !*connection;
}
int main(int argc,char **argv) {
    int once=0; long interval=1000;
    for(int i=1;i<argc;i++) {
        if(!strcmp(argv[i],"--once")) once=1;
        else if(!strcmp(argv[i],"--interval-ms")&&i+1<argc) {
            char *end; interval=strtol(argv[++i],&end,10); if(*end||interval<250||interval>10000) return 2;
        } else { fprintf(stderr,"Usage: battery_meter [--once] [--interval-ms 1000]\n"); return 2; }
    }
    io_connect_t conn=0;
    if(open_smc(&conn)) { fprintf(stderr,"Selected battery SMC readings unavailable.\n"); return 3; }
    char model[64]={0}; size_t model_size=sizeof(model);
    if(sysctlbyname("hw.model",model,&model_size,NULL,0)) { IOServiceClose(conn); return 3; }
    for(char *p=model;*p;p++) if(!((*p>='A'&&*p<='Z')||(*p>='a'&&*p<='z')||(*p>='0'&&*p<='9')||*p==','||*p=='-')) { IOServiceClose(conn); return 3; }
    KeyData version;
    if(read_key(conn,"BCF0",&version)||(version.info.size!=1&&version.info.size!=4)) { IOServiceClose(conn); return 3; }
    int modern=version.info.size==1;
    do {
        uint16_t current,voltage,temperature,design,full,remaining,cycles; int external,charging;
        if(word(conn,"B0AC","si16",&current)||word(conn,"B0AV","ui16",&voltage)||word(conn,"B0AT","ui16",&temperature)||
           word(conn,"B0DC","ui16",&design)||word(conn,"B0FC","ui16",&full)||word(conn,"B0RM","ui16",&remaining)||
           word(conn,"B0CT","ui16",&cycles)||flag(conn,"CHCE",&external)||flag(conn,"CHSC",&charging)) {
            fprintf(stderr,"Required selected battery key missing or its format changed.\n"); IOServiceClose(conn); return 4;
        }
        if(!modern) remaining=(remaining>>8)|(remaining<<8);
        double temp=temperature/10.0-273.15, probe=thermistor(conn), soc=full?(double)remaining/full:NAN;
        if(!design||!full||voltage<1000||voltage>30000||temp< -30||temp>100||!isfinite(soc)||soc<0||soc>1||abs((int16_t)current)>30000) {
            fprintf(stderr,"Selected battery data outside supported numeric bounds.\n"); IOServiceClose(conn); return 4;
        }
        struct timeval now; gettimeofday(&now,NULL);
        printf("{\"epochMs\":%.3f,\"batteryCurrentA\":%.6f,\"batteryVoltageV\":%.6f,\"batteryTempC\":%.4f,\"soc\":%.9f,\"remainingChargeAh\":%.6f,\"externalConnected\":%s,\"charging\":%s,\"batteryThermistorC\":",
            now.tv_sec*1000.0+now.tv_usec/1000.0,-(int16_t)current/1000.0,voltage/1000.0,temp,soc,remaining/1000.0,external?"true":"false",charging?"true":"false");
        if(isfinite(probe)&&probe> -30&&probe<100) printf("%.6f",probe); else printf("null");
        printf(",\"battery\":{\"designCapacityAh\":%.6f,\"fullChargeCapacityAh\":%.6f,\"cycleCount\":%u},\"hardware\":{\"model\":\"%s\"},\"remainingCapacityEncoding\":\"%s\"}\n",design/1000.0,full/1000.0,cycles,model,modern?"little-endian":"legacy-big-endian");
        fflush(stdout);
        if(!once) { struct timespec pause={interval/1000,(interval%1000)*1000000}; nanosleep(&pause,NULL); }
    } while(!once);
    IOServiceClose(conn); return 0;
}
