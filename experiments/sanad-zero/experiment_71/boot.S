.section .multiboot,"a"
.align 8
.long 0xe85250d6
.long 0
.long 24
.long -(0xe85250d6 + 24)
.short 0
.short 0
.long 8

.section .text
.code32
.global _start
.extern kernel_main
_start:
 cli
 /* Initialize COM1 and emit an early boot marker. */
 mov $0x3f9,%dx
 xor %al,%al
 outb %al,%dx
 mov $0x3fb,%dx
 mov $0x80,%al
 outb %al,%dx
 mov $0x3f8,%dx
 mov $3,%al
 outb %al,%dx
 mov $0x3f9,%dx
 xor %al,%al
 outb %al,%dx
 mov $0x3fb,%dx
 mov $3,%al
 outb %al,%dx
 mov $0x3fa,%dx
 mov $0xc7,%al
 outb %al,%dx
 mov $0x3fc,%dx
 mov $0x0b,%al
 outb %al,%dx
 mov $0x3f8,%dx
 mov $0x42,%al
 outb %al,%dx

 lgdt sanad_gdt_ptr
 ljmp $0x08,$sanad_gdt_ready
sanad_gdt_ready:
 mov $0x10,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%ss
 mov $sanad_stack_top,%esp
 mov $0x3f8,%dx
 mov $0x53,%al
 outb %al,%dx
 call kernel_main
sanad_hang:
 hlt
 jmp sanad_hang

.section .data
.align 8
sanad_gdt:
.quad 0
.quad 0x00CF9A000000FFFF
.quad 0x00CF92000000FFFF
sanad_gdt_end:
sanad_gdt_ptr:
.word sanad_gdt_end-sanad_gdt-1
.long sanad_gdt

.section .bss
.align 16
.skip 262144
sanad_stack_top:
