#include "rtc_time.h"
#include <stdint.h>
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static uint8_t cmos(uint8_t reg){outb(0x70,(uint8_t)(reg&0x7Fu));return inb(0x71);}
static unsigned int bcd(unsigned int x){return ((x>>4)*10u)+(x&15u);}
static int64_t days_from_civil(int y,unsigned int m,unsigned int d){
    y-=m<=2u;
    int era=(y>=0?y:y-399)/400;
    unsigned int yoe=(unsigned int)(y-era*400);
    unsigned int doy=(153u*(m+(m>2u?(unsigned int)-3:9u))+2u)/5u+d-1u;
    unsigned int doe=yoe*365u+yoe/4u-yoe/100u+doy;
    return (int64_t)era*146097+(int64_t)doe-719468;
}
static void civil_from_days(int64_t z,int *year,unsigned int *month,unsigned int *day){
    z+=719468;
    int64_t era=(z>=0?z:z-146096)/146097;
    unsigned int doe=(unsigned int)(z-era*146097);
    unsigned int yoe=(doe-doe/1460u+doe/36524u-doe/146096u)/365u;
    int y=(int)yoe+(int)(era*400);
    unsigned int doy=doe-(365u*yoe+yoe/4u-yoe/100u);
    unsigned int mp=(5u*doy+2u)/153u;
    unsigned int d=doy-(153u*mp+2u)/5u+1u;
    unsigned int m=mp+(mp<10u?3u:(unsigned int)-9);
    y+=(m<=2u);
    *year=y;*month=m;*day=d;
}
static int rtc_snapshot(int *year,unsigned int *month,unsigned int *day,unsigned int *hour,unsigned int *minute,unsigned int *second){
    for(unsigned int attempt=0;attempt<8;attempt++){
        unsigned int wait=0;while(wait<100000u&&(cmos(0x0Au)&0x80u))wait++;
        if(wait==100000u)continue;
        unsigned int s1=cmos(0x00u),mi=cmos(0x02u),h=cmos(0x04u),d=cmos(0x07u),mo=cmos(0x08u),y=cmos(0x09u),cent=cmos(0x32u),b=cmos(0x0Bu),valid=cmos(0x0Du);
        unsigned int s2=cmos(0x00u);
        if(s1!=s2 || !(valid&0x80u))continue;
        int pm=(h&0x80u)!=0;h&=0x7Fu;
        if(!(b&0x04u)){s1=bcd(s1);mi=bcd(mi);h=bcd(h);d=bcd(d);mo=bcd(mo);y=bcd(y);cent=bcd(cent);}
        if(!(b&0x02u)){h%=12u;if(pm)h+=12u;}
        int full_year=(cent>=19u&&cent<=99u)?(int)(cent*100u+y):(int)(y>=70u?1900u+y:2000u+y);
        if(full_year<2020||full_year>2199||mo<1u||mo>12u||d<1u||d>31u||h>23u||mi>59u||s1>59u)continue;
        *year=full_year;*month=mo;*day=d;*hour=h;*minute=mi;*second=s1;return 0;
    }
    return -1;
}
time_t sanad_rtc_time(time_t *out){
    int y;unsigned int mo,d,h,mi,s;
    if(rtc_snapshot(&y,&mo,&d,&h,&mi,&s)!=0)return (time_t)-1;
    int64_t epoch=days_from_civil(y,mo,d)*86400+(int64_t)h*3600+(int64_t)mi*60+s;
    time_t value=(time_t)epoch;
    if((int64_t)value!=epoch)return (time_t)-1;
    if(out)*out=value;
    return value;
}
struct tm *mbedtls_platform_gmtime_r(const time_t *value,struct tm *result){
    if(!value||!result)return 0;
    int64_t seconds=(int64_t)*value,days=seconds/86400,rem=seconds%86400;
    if(rem<0){rem+=86400;days--;}
    int y;unsigned int m,d;civil_from_days(days,&y,&m,&d);
    result->tm_year=y-1900;result->tm_mon=(int)m-1;result->tm_mday=(int)d;
    result->tm_hour=(int)(rem/3600);result->tm_min=(int)((rem%3600)/60);result->tm_sec=(int)(rem%60);
    result->tm_wday=(int)((days+4)%7);if(result->tm_wday<0)result->tm_wday+=7;
    result->tm_yday=(int)(days-days_from_civil(y,1u,1u));
    result->tm_isdst=0;
    return result;
}
int sanad_rtc_validate(void){
    time_t now=sanad_rtc_time(0);
    if(now==(time_t)-1)return -1;
    struct tm value;
    if(!mbedtls_platform_gmtime_r(&now,&value))return -2;
    if(value.tm_year+1900<2020||value.tm_year+1900>2199||value.tm_mon<0||value.tm_mon>11||value.tm_mday<1||value.tm_mday>31)return -3;
    return 0;
}
